import { privateKeyFile, protectedStorage } from './ehr-storage.mjs';
import { isIP, BlockList } from 'node:net';
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createSocket } from 'node:dgram';
import { hostname } from 'node:os';
import { builtInRoles, permissionDefinitions, resolveAccess, accessLevels, patientFieldDefinitions, documentAccessDefinitions } from '../ehr/permissions.js';
import { studies } from '../ehr/specialties.js';
import { chatModels, chatEfforts } from '../ehr/settings.js';

// Security (r1-security): passwords, demo second factors, sign-in throttling, security event log,
// hash-chained logs, syslog forwarding, rate limiting, unusual-activity rules, roles as data and HTTP security headers.

// Preset accounts sign in with this password until the person sets their own. Shown on the sign-in page in development and
// test; the shared demo does not show it, and a hosted one sets EHR_DEMO_PASSWORD because the default is public.
const publicDemoPassword = 'ehr-demo';
export const demoPassword = process.env.EHR_DEMO_PASSWORD || publicDemoPassword;
if (demoPassword.length < 8) throw new Error('EHR_DEMO_PASSWORD must have at least 8 characters.');

// Among environments with preset accounts, only the shared demo hides the password.
export function checkHostedCatalogueAccess(environment, staffPassword, cataloguePassword) {
  if (cataloguePassword) {
    if (cataloguePassword.length < 12) throw new Error('EHR_CATALOGUE_PASSWORD must have at least 12 characters.');
    return;
  }
  const staff = staffPassword?.trim();
  if (environment !== 'demo' || !staff || staff.length < 8 || staff === publicDemoPassword)
    throw new Error('Hosted full catalogues require EHR_CATALOGUE_PASSWORD or EHR_ENVIRONMENT=demo with a private EHR_DEMO_PASSWORD.');
}

// EHR_TRUSTED_PROXIES: comma-separated addresses or ranges (10.0.0.0/8). A mistyped entry stops the server: ignoring it
// would silently put every visitor behind the proxy's one address.
export function trustedProxies(list = process.env.EHR_TRUSTED_PROXIES || '') {
  const proxies = new BlockList();
  for (const entry of list.split(',').map(item => item.trim()).filter(Boolean)) {
    const [address, prefix] = entry.split('/'), family = { 4: 'ipv4', 6: 'ipv6' }[isIP(address)];
    try {
      if (!family) throw new Error();
      if (prefix === undefined) proxies.addAddress(address, family); else proxies.addSubnet(address, /^\d+$/.test(prefix) ? Number(prefix) : NaN, family);
    } catch { throw new Error(`EHR_TRUSTED_PROXIES: "${entry}" is not an address or a range such as 10.0.0.0/8.`); }
  }
  const trusted = address => Boolean(isIP(address)) && proxies.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');
  // The visitor is the nearest X-Forwarded-For address that is not one of the proxies: each proxy appends the address it
  // heard from, so entries to the left of that one are whatever the visitor chose to send.
  return (remote, forwardedFor) => {
    if (!trusted(remote)) return { trusted: false, ip: remote ?? null };
    const client = String(forwardedFor || '').split(',').map(item => item.trim()).findLast(item => !trusted(item));
    return { trusted: true, ip: isIP(client) ? client : remote };
  };
}

// Passwords are stored as "scrypt$N$r$p$salt$hash"; the earlier "salt:hash" format is verified and upgraded at the next sign-in.
const scryptParams = { N: 32768, r: 8, p: 3 };
export function hashPassword(password) {
  const salt = randomBytes(16), { N, r, p } = scryptParams;
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${scryptSync(password, salt, 32, { N, r, p, maxmem: 64 * 1024 ** 2 }).toString('hex')}`;
}
export function passwordMatches(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  const [N, r, p, salt, hash] = parts[0] === 'scrypt' ? parts.slice(1) : [16384, 8, 1, ...stored.split(':')];
  const expected = Buffer.from(hash || '', 'hex');
  if (!expected.length) return false;
  return timingSafeEqual(scryptSync(password, Buffer.from(salt, 'hex'), expected.length, { N: Number(N), r: Number(r), p: Number(p), maxmem: 64 * 1024 ** 2 }), expected);
}
export const needsRehash = stored => stored !== undefined && !stored.startsWith(`scrypt$${scryptParams.N}$${scryptParams.r}$${scryptParams.p}$`);

// RFC 6238 time-based one-time codes (HMAC-SHA1, 30 s, 6 digits), the format authenticator apps use.
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newTotpSecret = () => [...randomBytes(32)].map(byte => alphabet[byte & 31]).join('');
function base32(secret) {
  let bits = '';
  for (const character of secret) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  return Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)));
}
export function totp(secret, time = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(time / 30000)));
  const mac = createHmac('sha1', base32(secret)).update(counter).digest(), offset = mac[19] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1e6).padStart(6, '0');
}
// One step of clock drift either way is accepted. totpStep gives the matching time step, so a used code can be refused.
export const totpStep = (secret, code, time = Date.now()) => {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const step = [-1, 0, 1].find(offset => totp(secret, time + offset * 30000) === code);
  return step === undefined ? null : Math.floor(time / 30000) + step;
};
export const totpValid = (secret, code, time = Date.now()) => totpStep(secret, code, time) !== null;

// Demo ID-card certificates and their (mock) OCSP status. A real deployment asks the certificate authority's OCSP responder.
export const demoCertificates = {
  'demo-kai': { serial: '4F2A0091', status: 'revoked' },
};
export function ocspCheck(userId) {
  const certificate = { serial: createHash('sha256').update(userId).digest('hex').slice(0, 8).toUpperCase(), status: 'good', notAfter: '2029-12-31T21:59:59Z', ...demoCertificates[userId] };
  return { ...certificate, checkedAt: new Date().toISOString(), responder: 'Demo OCSP responder', levelOfAssurance: certificate.status === 'good' ? 'high' : null };
}

// HTTP security headers for EHR resources.
const basePolicy = "frame-ancestors 'none'; base-uri 'none'; object-src 'none'";
export const securityHeaders = (strict = true, staffPage = false) => ({
  'Content-Security-Policy': strict ? `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; ${basePolicy}` : basePolicy,
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': `camera=(${strict && staffPage ? 'self' : ''}), microphone=(${strict ? 'self' : ''}), geolocation=()`, 'Cross-Origin-Opener-Policy': 'same-origin',
});

// Optional HTTPS: TLS 1.2 and 1.3 only, forward-secret AEAD suites, hybrid post-quantum key exchange first where OpenSSL offers it.
export const tlsCiphers = 'ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256';
export const tlsOptions = (cert, key, ecdhCurve = 'X25519MLKEM768:X25519:P-256') => ({
  cert, key, minVersion: 'TLSv1.2', maxVersion: 'TLSv1.3', ciphers: tlsCiphers, honorCipherOrder: true, ecdhCurve,
  ciphersuites: 'TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256:TLS_AES_128_GCM_SHA256',
});

// Signing keys stay on the application side of the PostgreSQL connection.
export function openSecurity(db, databasePath) {
  // The chain key never sits in the database, so a copy of the database alone cannot re-seal edited rows.
  const keyPath = databasePath === ':memory:' ? null : `${databasePath}.audit-key`;
  let key = process.env.EHR_AUDIT_KEY;
  if (!key && keyPath) {
    key = privateKeyFile(keyPath, () => randomBytes(32).toString('hex'));
  }
  if (key !== undefined && key.trim().length < 32) throw new Error('The audit key must be at least 32 characters.');
  key ||= randomBytes(32).toString('hex');
  const seal = (previous, id, scope, data) => createHmac('sha256', key).update(`${previous ?? ''}|${id}|${scope}|${data}`).digest('hex');
  db.seal = seal;
  return { seal, keyPath, credentials: protectedStorage(key) };
}

const chained = [['audit', 'patient_id'], ['chart_access', 'patient_id'], ['security_events', 'kind']];
export const sealedLogs = chained.map(([table]) => table);
// Kept with the logs on restore: the anchors the pruned chains continue from.
export const logTables = [...sealedLogs, 'log_anchors'];
const requestBudget = Number(process.env.EHR_RATE_LIMIT) || 1200;

export function createSecurity(db, { seal, keyPath, settings, syslog = process.env.EHR_SYSLOG }) {
  db.exec(`CREATE TABLE IF NOT EXISTS security_events (id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL CHECK(data IS JSON), hash TEXT NOT NULL, rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE INDEX IF NOT EXISTS security_events_kind ON security_events(kind,id);
    CREATE TABLE IF NOT EXISTS role_definitions (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS log_anchors (tbl TEXT PRIMARY KEY, id BIGINT NOT NULL, hash TEXT NOT NULL, seal TEXT, rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);`);
  // The anchor is sealed too, so moving it forward to delete rows needs the key.
  const anchorSeal = (table, id, hash) => seal('anchor', id, table, hash);
  for (const [table] of chained) {
    db.exec(`CREATE OR REPLACE TRIGGER protect_log BEFORE UPDATE OR DELETE ON ${table}
      FOR EACH ROW EXECUTE FUNCTION ehr_protect_log()`);
  }
  // The newest row of each log, kept beside the key, outside the database: removing the newest rows or emptying a log
  // leaves a seal the chain no longer reaches. The file moves forward only while the chain continues from it.
  const headsPath = keyPath ? keyPath.replace(/\.audit-key$/, '') + '.log-heads' : null;
  const headStatements = Object.fromEntries(sealedLogs.map(table => [table, db.prepare(`SELECT hash FROM ${table} WHERE id=?`)]));
  const readAnchor = db.prepare('SELECT id, hash, seal FROM log_anchors WHERE tbl = ?');
  const readHeads = () => { try { return headsPath && existsSync(headsPath) ? JSON.parse(readFileSync(headsPath, 'utf8')) : {}; } catch { return {}; } };
  // A recorded head is reached when its row is still there unchanged, or retention removed it and the sealed anchor is that row.
  const reaches = (table, head) => {
    if (!head) return true;
    const row = headStatements[table].get(head.id), anchor = readAnchor.get(table);
    return row ? row.hash === head.hash : anchor?.id === head.id && anchor.hash === head.hash && anchor.seal === anchorSeal(table, anchor.id, anchor.hash);
  };
  const checkpointRows = db.prepare(sealedLogs.map(table => `
    SELECT '${table}' AS tbl, latest.id, latest.hash, previous.hash AS prior, a.id AS anchor_id, a.hash AS anchor_hash, a.seal
    FROM (SELECT ?::bigint AS id) wanted
    LEFT JOIN (SELECT id,hash FROM ${table} ORDER BY id DESC LIMIT 1) latest ON true
    LEFT JOIN ${table} previous ON previous.id=wanted.id
    LEFT JOIN log_anchors a ON a.tbl='${table}'`).join(' UNION ALL '));
  let writtenHeads = null;
  function checkpoint() {
    if (!headsPath) { db.dirtyLogs = false; return; }
    db.exec("BEGIN; SELECT pg_advisory_xact_lock(hashtext(current_schema()),hashtext('log-heads'))");
    try {
      writeHeads();
      db.exec('COMMIT');
      db.dirtyLogs = false;
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }
  function writeHeads() {
    const stored = readHeads();
    const rows = checkpointRows.all(...sealedLogs.map(table => stored[table]?.id ?? null));
    const heads = Object.fromEntries(rows.map(row => {
      const head = stored[row.tbl];
      const reached = !head || row.prior === head.hash || (row.prior == null && row.anchor_id === head.id &&
        row.anchor_hash === head.hash && row.seal === anchorSeal(row.tbl, head.id, head.hash));
      return [row.tbl, reached && row.id != null ? { id: row.id, hash: row.hash } : head ?? null];
    }));
    const text = JSON.stringify(heads);
    if (text !== writtenHeads) {
      writeFileSync(headsPath + '.tmp', text, { mode: 0o600 });
      renameSync(headsPath + '.tmp', headsPath);
      writtenHeads = text;
    }
  }
  // Retention: removes the leading run of rows matching `where` (rows are written in time order, so the old ones lead),
  // moves the anchor to the last removed seal and records the removal in the security log.
  function prune(table, where, ...params) {
    if (!sealedLogs.includes(table)) throw new Error(`${table} is not a sealed log.`);
    const kept = db.prepare(`SELECT min(id) AS id FROM ${table} WHERE NOT (${where})`).get(...params).id;
    const last = db.prepare(`SELECT id, hash FROM ${table} WHERE id < ? ORDER BY id DESC LIMIT 1`).get(kept ?? Number.MAX_SAFE_INTEGER);
    if (!last) return 0;
    db.prepare('INSERT INTO log_anchors(tbl,id,hash,seal) VALUES (?,?,?,?) ON CONFLICT(tbl) DO UPDATE SET id=excluded.id, hash=excluded.hash, seal=excluded.seal').run(table, last.id, last.hash, anchorSeal(table, last.id, last.hash));
    const removed = Number(db.prepare(`DELETE FROM ${table} WHERE id <= ?`).run(last.id).changes);
    event('log.pruned', null, { table, removed, anchorId: last.id });
    return removed;
  }
  function verify() {
    const heads = readHeads();
    return Object.fromEntries(chained.map(([table, scope]) => {
      const anchor = readAnchor.get(table);
      let previous = anchor?.hash ?? null, rows = 0, brokenAt = anchor && anchor.seal !== anchorSeal(table, anchor.id, anchor.hash) ? anchor.id : null;
      for (const row of db.prepare(`SELECT id, ${scope} AS scope, data, hash FROM ${table} ORDER BY id`).iterate()) {
        rows++;
        if (brokenAt === null && row.hash !== seal(previous, row.id, row.scope, row.data)) brokenAt = row.id;
        previous = row.hash;
      }
      // Rows removed from the end, or a log emptied, no longer reach the head recorded outside the database.
      const truncated = !reaches(table, heads[table]);
      if (brokenAt === null && truncated) brokenAt = heads[table].id;
      return [table, { rows, intact: brokenAt === null, brokenAt, head: previous, ...(truncated ? { truncated: true, headsFile: headsPath } : {}) }];
    }));
  }

  // Security events: sign-ins, sign-outs, refusals, server and browser errors. Real time, since the demo clock stands still.

  function event(kind, context, details = {}) {
    const entry = { action: kind, entityType: 'security', patientId: '', time: new Date().toISOString(), at: Date.now(), ip: context?.ip ?? null, sessionId: context?.sessionId ?? null, method: context?.method, route: context?.route, userAgent: context?.userAgent, ...details };
    db.appendLog('security_events', kind, JSON.stringify(entry));
  }
  const page = db.prepare(`SELECT id, jsonb_set(data::jsonb,'{id}',to_jsonb('SEC-' || lpad(id::text,greatest(6,length(id::text)),'0')))::text AS data FROM security_events WHERE $types = '["security"]' AND ($user = '' OR ehr_text(data,'$.userId') = $user OR ehr_text(data,'$.account') = $user)
    AND $patient = '' AND ($before = 0 OR id < $before) ORDER BY id DESC LIMIT $limit`);
  const countSince = db.prepare(`SELECT count(*) AS n FROM security_events WHERE kind = ? AND (ehr_text(data,'$.at')::bigint) > ? AND (?::text IS NULL OR ehr_text(data,'$.account') = ?) AND ehr_text(data,'$.ip') IS NOT DISTINCT FROM ?`);
  // Count failures per account and address pair, with a higher limit for one address across all accounts.
  function locked(account, ip) {
    const since = Date.now() - 15 * 60000, limit = settings().signInAttempts;
    return countSince.get('signin.failed', since, account, account, ip).n >= limit || countSince.get('signin.failed', since, null, null, ip).n >= limit * 10;
  }

  // Request context: address, browser and a short session id (a prefix of the stored token hash, never the token).
  const behindProxy = trustedProxies();
  function connection(req) {
    const { trusted, ip } = behindProxy(req.socket?.remoteAddress, req.headers['x-forwarded-for']);
    return { ip, secure: Boolean(req.socket?.encrypted || (trusted && req.headers['x-forwarded-proto'] === 'https')) };
  }
  const context = (req, route = '') => ({ ...connection(req), userAgent: String(req.headers['user-agent'] || '').slice(0, 200), method: req.method, route, sessionId: null });

  // Token bucket per address: requestBudget requests a minute with bursts up to the same number.
  const buckets = new Map();
  function rateLimited(ip) {
    const now = Date.now(), bucket = buckets.get(ip) || { tokens: requestBudget, at: now };
    bucket.tokens = Math.min(requestBudget, bucket.tokens + (now - bucket.at) * requestBudget / 60000);
    bucket.at = now;
    buckets.set(ip, bucket);
    if (buckets.size > 10000) buckets.clear();
    if (bucket.tokens < 1) return true;
    bucket.tokens--;
    return false;
  }

  // Optional RFC 5424 syslog over UDP (EHR_SYSLOG=host:port): every committed audit, access and security row, sent after each request.
  let forward = () => {};
  if (syslog) {
    const [host, port] = String(syslog).replace(/^udp:\/\//, '').split(':');
    const socket = createSocket(host.includes(':') ? 'udp6' : 'udp4');
    socket.on('error', () => console.warn('EHR syslog delivery failed.'));
    socket.unref();
    const cursors = Object.fromEntries(chained.map(([table]) => [table, db.prepare(`SELECT coalesce(max(id),0) AS id FROM ${table}`).get().id]));
    const machine = hostname().replace(/\s/g, '-') || '-';
    forward = () => {
      for (const [table] of chained) {
        for (const row of db.prepare(`SELECT id, data, hash FROM ${table} WHERE id > ? ORDER BY id LIMIT 500`).all(cursors[table])) {
          cursors[table] = row.id;
          const data = JSON.parse(row.data), severity = /failed|refused|error|locked/.test(data.action) ? 4 : 6;
          const message = `<${10 * 8 + severity}>1 ${new Date().toISOString()} ${machine} ehis-ehr ${process.pid} ${table} [ehr@32473 id="${row.id}" seal="${row.hash}"] ${data.action}`;
          try { socket.send(Buffer.from(message), Number(port) || 514, host); }
          catch { console.warn('Invalid EHR syslog destination.'); }
        }
      }
    };
  }

  // Roles as data: the seeded roles, then any an administrator added or changed.
  const readRoles = db.prepare('SELECT data FROM role_definitions ORDER BY rowid');
  const saveRoleRow = db.prepare('INSERT INTO role_definitions (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  function roles(saved = readRoles.all().map(row => JSON.parse(row.data))) {
    return [...builtInRoles.map(role => ({ ...role, ...saved.find(item => item.id === role.id), builtIn: true })), ...saved.filter(item => !builtInRoles.some(role => role.id === item.id))];
  }
  function saveRole(id, body, fail) {
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(id)) fail(400, 'A role code has 2 to 31 lowercase letters, digits or hyphens.');
    const before = roles().find(role => role.id === id) || null;
    const label = typeof body.label === 'string' ? body.label.trim() : '';
    if (!label || label.length > 60 || /[\u0000-\u001f]/.test(label)) fail(400, 'Give the role a name of 1 to 60 characters.');
    if (roles().some(role => role.id !== id && role.label.toLocaleLowerCase() === label.toLocaleLowerCase())) fail(400, 'Another role already has this name.');
    if (body.basedOn !== null && !builtInRoles.some(role => role.basedOn && role.id === body.basedOn)) fail(400, 'Choose the clinical role this role works as, or none.');
    if (before?.builtIn && body.basedOn !== before.basedOn) fail(400, 'A seeded role keeps its work area.');
    if (!Array.isArray(body.permissions) || body.permissions.some(key => !Object.hasOwn(permissionDefinitions, key)) || new Set(body.permissions).size !== body.permissions.length) fail(400, 'Choose rights from the list.');
    const adGroup = typeof body.adGroup === 'string' ? body.adGroup.trim() : '';
    if (adGroup.length > 120 || /[\u0000-\u001f]/.test(adGroup)) fail(400, 'The directory group name can have up to 120 characters.');
    const studyIds = body.studyIds ?? null;
    if (studyIds !== null && (!Array.isArray(studyIds) || new Set(studyIds).size !== studyIds.length || studyIds.some(id => !studies.some(study => study.id === id)))) fail(400, 'Choose known studies for this role.');
    const policy = (value, definitions, message) => {
      if (value === undefined) return {};
      if (!value || typeof value !== 'object' || Array.isArray(value) || Object.entries(value).some(([key, level]) => !Object.hasOwn(definitions, key) || !accessLevels.includes(level))) fail(400, message);
      return Object.fromEntries(Object.keys(definitions).filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]]));
    };
    const fieldAccess = policy(body.fieldAccess === undefined ? before?.fieldAccess : body.fieldAccess, patientFieldDefinitions, 'Choose known patient fields and valid access levels.');
    const documentAccess = policy(body.documentAccess === undefined ? before?.documentAccess : body.documentAccess, documentAccessDefinitions, 'Choose known document types and valid access levels.');
    if (body.idleMinutes !== null && !(Number.isInteger(body.idleMinutes) && body.idleMinutes >= 1 && body.idleMinutes <= 720)) fail(400, 'Enter a whole number from 1 to 720, or leave it empty.');
    const models = body.chatModels === undefined ? before?.chatModels ?? ['default'] : body.chatModels;
    const effort = body.chatEffort === undefined ? before?.chatEffort ?? 'medium' : body.chatEffort;
    if (!Array.isArray(models) || new Set(models).size !== models.length || models.some(id => !chatModels.some(([key]) => id === key)) || !chatEfforts.some(([key]) => key === effort)) fail(400, 'Choose listed chat models and a valid thinking effort.');
    const after = { id, label, basedOn: body.basedOn, permissions: body.permissions, adGroup, idleMinutes: body.idleMinutes, studyIds, fieldAccess, documentAccess, chatModels: models, chatEffort: effort };
    const defaults = { fieldAccess: {}, documentAccess: {}, chatModels: ['default'], chatEffort: 'medium' };
    if (before && Object.keys(after).every(field => JSON.stringify(before[field] ?? defaults[field] ?? null) === JSON.stringify(after[field]))) fail(400, 'No changes to save.');
    saveRoleRow.run(id, JSON.stringify(after));
    const { builtIn, ...previous } = before || {};
    return { before: before ? previous : null, after };
  }
  // A person's stored access ({ roles, admin, headOf, grants, revokes, idleMinutes }) resolved against the current roles.
  const access = (stored, definitions = roles()) => ({ ...stored, ...resolveAccess(stored.roles, definitions, stored.grants, stored.revokes) });

  // Unusual-activity rules over the access and security logs; thresholds are organisation settings.
  const accessRows = db.prepare(`SELECT patient_id AS "patientId", ehr_text(data,'$.userId') AS "userId", ehr_text(data,'$.userName') AS "userName", ehr_text(data,'$.after.reason') AS reason, (ehr_text(data,'$.seenAt')::bigint) AS at FROM chart_access WHERE (ehr_text(data,'$.seenAt')::bigint) > ? AND ehr_text(data,'$.action') = 'chart.opened'`);
  const eventRows = db.prepare(`SELECT kind, ehr_text(data,'$.account') AS account, ehr_text(data,'$.userId') AS "userId", ehr_text(data,'$.userName') AS "userName", ehr_text(data,'$.ip') AS ip, (ehr_text(data,'$.at')::bigint) AS at FROM security_events WHERE kind IN ('signin.failed','request.refused') AND (ehr_text(data,'$.at')::bigint) > ?`);
  function alerts() {
    const now = Date.now(), hour = 3600000, rules = settings(), found = [];
    const opened = accessRows.all(now - 24 * hour);
    for (const [, rows] of Map.groupBy(opened.filter(row => row.reason && row.at > now - hour), row => row.userId)) if (rows.length >= rules.alertReasonOpenings) found.push({ rule: 'reasonOpenings', userId: rows[0].userId, userName: rows[0].userName, count: rows.length, at: rows.at(-1).at });
    for (const [, rows] of Map.groupBy(opened.filter(row => row.reason === 'emergency'), row => row.userId)) if (rows.length >= rules.alertEmergencyOpenings) found.push({ rule: 'emergencyOpenings', userId: rows[0].userId, userName: rows[0].userName, count: rows.length, at: rows.at(-1).at });
    for (const [patientId, rows] of Map.groupBy(opened, row => row.patientId)) { const people = new Set(rows.map(row => row.userId)); if (people.size >= rules.alertPatientViewers) found.push({ rule: 'patientViewers', patientId, count: people.size, at: rows.at(-1).at }); }
    const events = eventRows.all(now - 24 * hour);
    const failures = events.filter(row => row.kind === 'signin.failed' && row.at > now - 15 * 60000);
    for (const [account, rows] of Map.groupBy(failures.filter(row => row.account), row => row.account)) if (rows.length >= rules.alertFailedSignIns) found.push({ rule: 'failedSignIns', account, count: rows.length, at: rows.at(-1).at });
    for (const [ip, rows] of Map.groupBy(failures, row => row.ip)) if (rows.length >= rules.alertFailedSignIns && new Set(rows.map(row => row.account)).size > 1) found.push({ rule: 'failedSignInsAddress', ip, count: rows.length, at: rows.at(-1).at });
    for (const [, rows] of Map.groupBy(events.filter(row => row.kind === 'request.refused' && row.userId && row.at > now - hour), row => row.userId)) if (rows.length >= rules.alertRefusals) found.push({ rule: 'refusals', userId: rows[0].userId, userName: rows[0].userName, count: rows.length, at: rows.at(-1).at });
    return found.sort((a, b) => b.at - a.at).map(item => ({ ...item, time: new Date(item.at).toISOString() }));
  }

  return { verify, prune, event, page, locked, context, rateLimited, forward: () => forward(), checkpoint, roles, saveRole, access, alerts, keyPath, headsPath };
}

// CSV export of log entries: one row per entry, the full entry as JSON in the last column.
export function toCsv(entries) {
  const cell = value => { const text = value === undefined || value === null ? '' : typeof value === 'string' ? value : JSON.stringify(value); return /[",\r\n]/.test(text) || /^[=+\-@\t\r\n]/.test(text) ? `"${(/^[=+\-@\t\r\n]/.test(text) ? "'" : '') + text.replace(/"/g, '""')}"` : text; };
  const columns = ['id', 'time', 'action', 'userId', 'userName', 'role', 'patientId', 'entityType', 'entityId', 'ip', 'sessionId', 'changeReason'];
  return [[...columns, 'entry'].join(','), ...entries.map(entry => [...columns.map(column => cell(entry[column])), cell(entry)].join(','))].join('\r\n');
}
