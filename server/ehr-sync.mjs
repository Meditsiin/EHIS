// Change log for sharing between hospitals. Step 1: every change to a patient's clinical rows is appended to sync_events
// by trigger, in the same transaction as the change. Step 2: the log is hash-chained and its latest entry is signed with
// this hospital's key, so another hospital can check that what it received is what was written. Step 3: partner hospitals
// are paired by an administrator; a clinician requests a patient's records from them with a reason, the holder logs the
// disclosure and keeps a subscription, and a scheduled pull brings later changes. Received rows are kept apart, read only.
// Step 4: the locator. Each hospital publishes in its log which patients it holds, as keyed tokens of the personal code;
// every partner copies those entries at the pull, so a request goes only to the hospitals that hold the patient.
// Step 5: partners are witnesses and keep backups. Each hospital keeps and countersigns the signed heads of the logs it
// pulls from, so a rewritten or shortened log, and a restore from an older backup, are noticed; and each backup is
// encrypted with a key only this hospital has and stored at partner hospitals, which cannot read it.
// Step 6: an enrolled hospital takes its peers and locator key from a majority-signed membership chain.
// Step 7: core routing. Regional and central hospitals pull from every member and pass the locator on; the others pull
// from them only, and from every member when none of them answers (see "Core routing" below).
// Step 8: staff settings. A person's own settings follow them between the hospitals where an administrator linked their
// account to the same personal code (see "Staff settings" below).
import { createMembership, isCore, locatorId, membershipTables } from './ehr-membership.mjs';
import { createCipheriv, createDecipheriv, createHash, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify as verifySignature } from 'node:crypto';
import { once } from 'node:events';
import { privateKeyFile, protectedStorage } from './ehr-storage.mjs';
import { closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { accessReasons } from '../ehr/access-log.js';
import { parsePersonalCode } from '../ehr/adt.js';
import { allows } from '../ehr/permissions.js';
import { reviewRows } from './ehr-outside-review.mjs';

// Only these tables are logged. A table that is not listed stays in this hospital, so a new clinical table is shared
// only when someone adds it here on purpose. Left out: logs, sign-ins, tasks, messages, beds, scheduling, billing and
// configuration, and patient_merges and attachment_files (identity merges and file contents need their own exchange).
export const sharedTables = [
  'patients', 'patient_details', 'encounters', 'ed_visits',
  'notes', 'diagnoses', 'discharge_documents', 'work_certificates', 'care_transitions', 'referrals', 'consilia',
  'orders', 'service_orders', 'lab_results', 'imaging_orders', 'imaging_reports',
  'medications', 'doses', 'home_medications', 'infusion_events', 'medication_entries',
  'vitals', 'event_updates', 'nursing_entries', 'icu_entries', 'operations',
  'io_records', 'specialty_records', 'case_scores', 'body_marks', 'form_values', 'patient_forms', 'attachments',
];
// A note written for its author and named people only stays in this hospital: to other hospitals it does not exist.
const staysHere = (table, row) => table === 'notes' ? `coalesce(ehr_text(${row}.data,'$.audience'),'') = 'author-and-named'` : 'false';
// The log, its state, the partner hospitals and what was received from them. None of these are patient rows to copy into
// a test database, and the state (sync_state) is never rewound by a restore.
export const syncTables = ['sync_events', 'sync_state', 'sync_peers', 'sync_quarantine', 'sync_incidents', 'sync_subscriptions', 'remote_rows', 'locator', 'sync_receipts', ...membershipTables];
// shortcut: a fixed period stands in for "while the patient is in care here"; end the subscription with the care relationship once that is decided.
const subscriptionDays = 30, pageSize = 500;
// A bulk rewrite (restore, demo reset) runs these two inside its own transaction: nothing is logged while it replaces
// the rows, and the new epoch marks that the data was replaced at this point. A rollback undoes the pause as well.
export const pauseSync = 'UPDATE sync_state SET paused = 1';
export const resumeSyncInNewEpoch = 'UPDATE sync_state SET paused = 0, epoch = epoch + 1';

// The hash of one log entry: it covers the hash of the entry before it (null for the first) and every column of its own.
// A plain SHA-256, not the keyed seal of the audit logs: another hospital must be able to compute it.
export const chainHash = (previous, row) => createHash('sha256').update(JSON.stringify([previous, row.seq, row.epoch, row.tbl, row.key, row.patient_id, row.data, row.at])).digest('hex');

// Runs after every module has created its tables. The triggers are plain SQL, so writes from any connection are logged.
export function createSync(db, { databasePath = ':memory:', backupDirectory = null, event = () => {}, fail, fields, text, json, send, change, audit, isAdmin, records, personalCodes, staff, canRead, disclose, incidents } = {}) {
  // Read once per installation. A recovery operator can inspect the local roster and
  // apply quarantine before allowing any hospital exchange on the next start.
  const exchangeHeld = process.env.EHR_EXCHANGE_HOLD === '1';
  const holdMessage = 'Hospital exchange is on hold.';
  const requireExchange = () => { if (exchangeHeld) fail(503, holdMessage); };
  // Clinical payloads are retired after the subscription window. The signed chain remains verifiable.
  db.exec(`CREATE TABLE IF NOT EXISTS sync_state (id BIGINT PRIMARY KEY CHECK(id = 1), epoch BIGINT NOT NULL DEFAULT 1, paused BIGINT NOT NULL DEFAULT 0, rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    INSERT INTO sync_state(id) VALUES (1) ON CONFLICT DO NOTHING;
    CREATE TABLE IF NOT EXISTS sync_events (seq BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, epoch BIGINT NOT NULL, tbl TEXT NOT NULL, key TEXT NOT NULL, patient_id TEXT NOT NULL, data TEXT, at TEXT NOT NULL DEFAULT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY);`);
  const snapshots = [];
  for (const table of sharedTables) {
    const columns = db.columns(table);
    const keys = columns.filter(column => column.pk).sort((a,b) => a.pk-b.pk).map(column => column.name);
    if (!keys.length || !columns.some(column => column.name === 'data')) throw Error('Invalid shared table ' + table);
    const patientColumn = table === 'patients' ? 'id' : columns.some(column => column.name === 'patient_id') ? 'patient_id' : '';
    const patient = patientColumn ? 'r.' + patientColumn : "ehr_text(r.data,'$.patientId')";
    const key = keys.map(name => 'r."' + name + '"').join(',');
    db.exec(`CREATE OR REPLACE TRIGGER sync_row AFTER INSERT OR UPDATE OR DELETE ON "${table}"
      FOR EACH ROW EXECUTE FUNCTION ehr_exchange('${patientColumn}', '${keys.join(',')}')`);
    if (!patientColumn) db.exec(`CREATE INDEX IF NOT EXISTS "${table}_patient" ON "${table}"(ehr_text(data,'$.patientId'))`);
    snapshots.push(db.prepare(`SELECT '${table}' AS tbl, array_to_json(ARRAY[${key}])::text AS key, r.data FROM "${table}" r
      WHERE ${patient}=? AND NOT (${staysHere(table,'r')})`));
  }

  // The chain. hash is NULL until the event is sealed; sig is set on the entry that was the latest when it was sealed.
  for (const column of ['hash', 'sig', 'retirement_sig']) if (!db.columns('sync_events').some(c => c.name === column)) db.exec(`ALTER TABLE sync_events ADD COLUMN ${column} TEXT`);
  db.exec(`CREATE INDEX IF NOT EXISTS sync_events_unsealed ON sync_events(seq) WHERE hash IS NULL;
    CREATE INDEX IF NOT EXISTS sync_events_patient ON sync_events(patient_id, seq);
    CREATE INDEX IF NOT EXISTS sync_events_locator ON sync_events(seq) WHERE tbl = 'locator';`);
  // The signing key (Ed25519) never sits in the database, so a copy of the database alone cannot sign a rewritten log.
  const keyPath = databasePath === ':memory:' ? null : `${databasePath}.sync-key`;
  let pem = process.env.EHR_SYNC_KEY;
  if (!pem && keyPath) {
    pem = privateKeyFile(keyPath, () => generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }));
  }
  const privateKey = pem ? createPrivateKey(pem) : generateKeyPairSync('ed25519').privateKey, publicKey = createPublicKey(privateKey);
  const signed = row => Boolean(row.hash && row.sig) && verifySignature(null, Buffer.from(row.hash, 'hex'), publicKey, Buffer.from(row.sig, 'base64'));

  // --- Locator: which hospital holds which patient ---
  // A patient is named by a token, HMAC-SHA256 of the personal code under a key every hospital of the network shares:
  // the same patient gives the same token everywhere, and without the key a token cannot be tried against personal codes.
  // Standalone installations and manually paired partners use a file. Enrollment supersedes it.
  const locatorPath = databasePath === ':memory:' ? null : `${databasePath}.locator-key`;
  let locatorKey = process.env.EHR_LOCATOR_KEY;
  if (!locatorKey && locatorPath) {
    locatorKey = privateKeyFile(locatorPath, () => randomBytes(32).toString('hex'));
  }
  locatorKey = (locatorKey ?? randomBytes(32).toString('hex')).trim();
  // Personal codes are few enough to try them all, so the key is all that protects a token.
  if (locatorKey.length < 32) throw new Error('The locator key must be at least 32 characters.');
  // Told to partners, so two hospitals with different keys notice instead of silently finding nothing.
  let locatorKeyId = locatorId(locatorKey);
  // Personal code → token, or null for a code that is not valid. Kept, because checking and hashing every patient's code
  // again at each patient write took about a second for 10,000 patients.
  const tokens = new Map();
  const demo = ['development', 'demo', 'test'].includes(db.prepare("SELECT value FROM ops_meta WHERE key='environment'").get()?.value);
  const knownCode = code => parsePersonalCode(code) || (demo && /^9[89]\d{9}$/.test(code));
  const tokenOf = personalCode => { let token = tokens.get(personalCode); if (token === undefined) tokens.set(personalCode, token = knownCode(personalCode) ? createHmac('sha256', locatorKey).update(personalCode).digest('hex') : null); return token; };
  // A linked staff account is published the same way, so the other hospitals where the person works find it. The token
  // is made from other text than a patient's, so one person's two tokens cannot be matched.
  const staffToken = personalCode => createHmac('sha256', locatorKey).update('staff\n' + personalCode).digest('hex');
  const staffTokens = () => new Map(staff.linked().map(([personalCode, id]) => [staffToken(personalCode), id]));
  // hospital '' is this hospital: the entries it published. Every other row was copied from that hospital's log.
  db.exec(`CREATE TABLE IF NOT EXISTS locator (token TEXT NOT NULL, hospital TEXT NOT NULL, PRIMARY KEY(token, hospital), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE INDEX IF NOT EXISTS locator_hospital ON locator(hospital, token)`);
  // epoch and seq: where in the publishing hospital's own log the entry was published. The same entry can arrive from
  // that hospital and from every core hospital that passes it on, in any order; the position says which is newer.
  for (const column of ['epoch', 'seq']) if (!db.columns('locator').some(c => c.name === column)) db.exec(`ALTER TABLE locator ADD COLUMN ${column} BIGINT NOT NULL DEFAULT 0`);
  if (!db.columns('sync_state').some(c => c.name === 'locator_key_id')) db.exec('ALTER TABLE sync_state ADD COLUMN locator_key_id TEXT');
  const locate = db.prepare('INSERT INTO locator(token,hospital) VALUES (?,?) ON CONFLICT DO NOTHING');
  const published = db.prepare("SELECT token FROM locator WHERE hospital=''"), epochNow = db.prepare('SELECT epoch FROM sync_state');
  // A locator entry in the log: key is the token, data '{}' while this hospital holds the patient and NULL once it no longer does.
  const logLocator = db.prepare("INSERT INTO sync_events(epoch,tbl,key,patient_id,data) SELECT epoch,'locator',json_build_array(?::text)::text,'',? FROM sync_state");
  let publishedEpoch = null, have = null; // have: the tokens published, as last read or written here
  let stale = true; // the published entries may no longer match the patients
  // Re-keying can touch every patient. Publish one short page per turn, then reconcile any
  // patient edits made while the background scan was running. No transaction spans a yield.
  let rebuilding = null;
  function rebuild() {
    const scan = rebuilding = personalCodes(50);
    const epoch = epochNow.get().epoch, built = new Set();
    stale = false;
    const step = () => {
      if (!db.isOpen || scan !== rebuilding) return;
      try {
        const { value, done } = scan.next();
        if (done) {
          rebuilding = null;
          stale = true; // the staff entries are added by publish()
          have = built;
          publishedEpoch = epoch;
          seal();
          return;
        }
        transaction(() => {
          for (const code of value) {
            const token = tokenOf(code);
            if (token && !built.has(token)) {
              built.add(token);
              locate.run(token, '');
              logLocator.run(token, '{}');
            }
          }
        });
        seal();
        setImmediate(step);
      } catch (error) { rebuilding = null; stale = true; console.error('EHR locator rebuild failed:', error); }
    };
    step();
  }
  // Brings the published entries in line with the patients this hospital has. The triggers cannot compute a token, so
  // sealing calls this: at start, in a new epoch, and when it has sealed a patient row.
  const publishNew = db.prepare(`WITH added AS (
      INSERT INTO locator(token,hospital) SELECT unnest(?::text[]),''
      ON CONFLICT DO NOTHING RETURNING token)
    INSERT INTO sync_events(epoch,tbl,key,patient_id,data)
    SELECT epoch,'locator',json_build_array(token)::text,'','{}' FROM sync_state CROSS JOIN added`);
  const withdraw = db.prepare(`WITH removed AS (
      DELETE FROM locator WHERE hospital='' AND token=ANY(?::text[]) RETURNING token)
    INSERT INTO sync_events(epoch,tbl,key,patient_id,data)
    SELECT epoch,'locator',json_build_array(token)::text,'',NULL FROM sync_state CROSS JOIN removed`);
  function publish() {
    const epoch = epochNow.get().epoch;
    if (epoch !== publishedEpoch) have = new Set(published.all().map(row => row.token)); // a restore or a reset may have replaced them
    const want = new Set([...personalCodes().map(tokenOf).filter(Boolean), ...staffTokens().keys()]);
    db.exec('BEGIN');
    try {
      const added = [...want].filter(token => !have.has(token));
      const removed = [...have].filter(token => !want.has(token));
      if (added.length) publishNew.run(added);
      if (removed.length) withdraw.run(removed);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    have = want; publishedEpoch = epoch; stale = false;
  }
  // If the patients cannot be read, the log is still sealed and publishing is
  // tried again at the next sealing.
  let publishError = null;
  function tryPublish() {
    try { publish(); publishError = null; } catch (error) {
      if (publishError !== error.message) console.error('EHR locator publishing failed:', error);
      publishError = error.message;
    }
  }

  const firstUnsealed = db.prepare('SELECT min(seq) AS seq FROM sync_events WHERE hash IS NULL');
  const entryBefore = db.prepare('SELECT seq, hash, sig FROM sync_events WHERE seq < ? ORDER BY seq DESC LIMIT 1');
  const sealBatch = 500;
  const page = db.prepare(`SELECT seq, epoch, tbl, key, patient_id, data, at FROM sync_events WHERE seq >= ? ORDER BY seq LIMIT ${sealBatch}`);
  const setHashes = db.prepare(`UPDATE sync_events AS e SET hash=batch.hash, sig=NULL
    FROM unnest(?::bigint[], ?::text[]) AS batch(seq,hash) WHERE e.seq=batch.seq`);
  const setSignature = db.prepare('UPDATE sync_events SET sig=? WHERE seq=?');
  const unverified = 'unverified'; // stands in place of a signature on an entry the chain was extended from without one
  let trusted = null; // the latest entry this process signed, so it is not checked again at every request
  let sealingOn = false; // a backlog is being sealed between requests
  // Seals the events written since the last call, in order: each hash covers the one before it, and the last is signed.
  // Runs at start and after every request, so an event written by another connection is sealed a little later.
  // A rewrite by someone who can also read the key file, or the removal of the newest entries, is not noticed here. The
  // partner hospitals notice it: they keep the heads they saw (see checkWitness and the pull).
  // A backlog (a bulk import, or a first start on existing data) is sealed one batch at a time between requests, so no
  // request waits for all of it.
  function seal() {
    if (!rebuilding && (stale || epochNow.get().epoch !== publishedEpoch)) tryPublish();
    const first = firstUnsealed.get().seq;
    if (first === null) return 0;
    const head = entryBefore.get(first);
    // An entry this hospital did not sign (a rewritten log, or a replaced key) is marked for good before the chain goes on from it;
    // otherwise the next signature would quietly vouch for it.
    const vouched = !head || head.hash === trusted || signed(head);
    let previous = head?.hash ?? null;
    const rows = page.all(first);
    db.exec('BEGIN');
    try {
      // Another worker may have sealed this batch while we waited for the writer.
      db.exec("SELECT pg_advisory_xact_lock(hashtext(current_schema()),hashtext('sync-seal'))");
      if (firstUnsealed.get().seq !== first) { db.exec('ROLLBACK'); return 0; }
      if (!vouched) setSignature.run(unverified, head.seq);
      const hashes = rows.map(row => (previous = chainHash(previous, row)));
      setHashes.run(rows.map(row => row.seq), hashes);
      setSignature.run(sign(null, Buffer.from(previous, 'hex'), privateKey).toString('base64'), rows.at(-1).seq);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    trusted = previous;
    if (!vouched) event('sync.unverified', null, { seq: head.seq });
    if (rows.some(row => row.tbl === 'patients')) { stale = true; if (!rebuilding) tryPublish(); }
    // More to seal: the rest of a backlog, or the locator entries just published.
    if ((rows.length === sealBatch || firstUnsealed.get().seq !== null) && !sealingOn) {
      sealingOn = true;
      setImmediate(() => { sealingOn = false; try { if (db.isOpen) seal(); } catch (error) { console.error('EHR change log sealing failed:', error); } });
    }
    return rows.length;
  }
  // The same answer as the audit logs' check gives per log: unsealed events may only be the newest ones, every hash must
  // follow from the one before it, no entry may be marked unverified, and the latest sealed entry must carry this hospital's signature.
  // Bind the retained digest to the original position, predecessor and timestamp. Peers can
  // continue checking every previously witnessed head after the original payload is gone.
  const retirementProof = (previous, row) => Buffer.from(JSON.stringify(['ehis:retired:v1', previous, row.seq, row.epoch, row.at, row.hash]));
  const validEvent = (previous, row) => row.tbl === 'retired'
    ? row.key === '[]' && row.patient_id === '' && row.data === null && Boolean(row.retirement_sig)
      && verifySignature(null, retirementProof(previous, row), publicKey, Buffer.from(row.retirement_sig, 'base64'))
    : !row.retirement_sig && row.hash === chainHash(previous, row);
  function verify() {
    let previous = null, rows = 0, brokenAt = null, head = null, open = false;
    for (const row of db.logRows('sync_events', 'seq, epoch, tbl, key, patient_id, data, at, hash, sig, retirement_sig')) {
      rows++;
      if (row.hash === null) { open = true; continue; }
      if (brokenAt === null && (open || row.sig === unverified || !validEvent(previous, row))) brokenAt = row.seq;
      previous = row.hash; head = row;
    }
    if (brokenAt === null && head && !signed(head)) brokenAt = head.seq;
    return { rows, intact: brokenAt === null, brokenAt, head: head?.hash ?? null };
  }

  // --- Exchange with partner hospitals ---
  // This hospital's id is a fingerprint of its public key, so nobody can claim an id whose key they do not hold.
  const fingerprint = key => createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex').slice(0, 16);
  const identity = { id: fingerprint(publicKey), publicKey: publicKey.export({ type: 'spki', format: 'pem' }), locatorKey: locatorKeyId };
  db.exec(`CREATE TABLE IF NOT EXISTS sync_peers (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS sync_quarantine (peer TEXT PRIMARY KEY, url TEXT NOT NULL, registry_code TEXT, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS sync_subscriptions (peer TEXT NOT NULL, direction TEXT NOT NULL CHECK(direction IN ('in','out')), patient_id TEXT NOT NULL, data TEXT NOT NULL CHECK(data IS JSON), PRIMARY KEY(peer, direction, patient_id), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS remote_rows (origin TEXT NOT NULL, tbl TEXT NOT NULL, key TEXT NOT NULL, patient_id TEXT NOT NULL, data TEXT NOT NULL CHECK(data IS JSON), seq BIGINT, PRIMARY KEY(origin, tbl, key), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE INDEX IF NOT EXISTS remote_rows_patient ON remote_rows(patient_id);`);
  const readPeers = db.prepare('SELECT data FROM sync_peers ORDER BY rowid'), readPeer = db.prepare('SELECT data FROM sync_peers WHERE id=?');
  const writePeer = db.prepare('INSERT INTO sync_peers(id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  const peers = () => readPeers.all().map(row => JSON.parse(row.data)), peerOf = id => { const row = readPeer.get(id); return row ? JSON.parse(row.data) : null; };
  const savePeer = (id, changes) => { const peer = peerOf(id); if (peer) writePeer.run(id, JSON.stringify({ ...peer, ...changes })); };
  const readSubscription = db.prepare('SELECT data FROM sync_subscriptions WHERE peer=? AND direction=? AND patient_id=?');
  const writeSubscription = db.prepare('INSERT INTO sync_subscriptions(peer,direction,patient_id,data) VALUES (?,?,?,?) ON CONFLICT(peer,direction,patient_id) DO UPDATE SET data=excluded.data');
  const subscription = (peer, direction, patientId) => { const row = readSubscription.get(peer, direction, patientId); return row ? JSON.parse(row.data) : null; };
  const followed = db.prepare("SELECT patient_id, data FROM sync_subscriptions WHERE peer=? AND direction='out'");
  const following = peer => followed.all(peer).map(row => ({ patientId: row.patient_id, ...JSON.parse(row.data) }));
  const outsideIds = db.prepare("SELECT DISTINCT patient_id FROM sync_subscriptions WHERE direction='out'");
  db.exec("CREATE INDEX IF NOT EXISTS sync_subscriptions_out ON sync_subscriptions(patient_id) WHERE direction='out'");
  const outsideOne = db.prepare("SELECT patient_id FROM sync_subscriptions WHERE direction='out' AND patient_id=? LIMIT 1");
  const outsidePatientIds = id => new Set((id === undefined ? outsideIds.all() : outsideOne.all(id)).map(row => row.patient_id));
  const putRow = db.prepare('INSERT INTO remote_rows(origin,tbl,key,patient_id,data,seq) VALUES (?,?,?,?,?,?) ON CONFLICT(origin,tbl,key) DO UPDATE SET patient_id=excluded.patient_id, data=excluded.data, seq=excluded.seq');
  const dropRow = db.prepare('DELETE FROM remote_rows WHERE origin=? AND tbl=? AND key=?');
  const transaction = work => { db.exec('BEGIN'); try { const result = work(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; } };
  // What was received about a patient from one hospital goes when the subscription ends.
  const unfollow = (peer, patientId) => transaction(() => { db.prepare('DELETE FROM remote_rows WHERE origin=? AND patient_id=?').run(peer, patientId); db.prepare("DELETE FROM sync_subscriptions WHERE peer=? AND direction='out' AND patient_id=?").run(peer, patientId); });

  // Local isolation is independent of the shared roster. Removal, re-pairing, restart and
  // clinical restore must not clear it. A replacement needs its own recovery decision.
  const restrictions = db.prepare('SELECT peer, data FROM sync_quarantine WHERE peer=? OR url=? OR registry_code=? ORDER BY rowid DESC');
  function quarantineOf(peer) {
    const matches = restrictions.all(peer.id, peer.url ?? null, peer.registryCode ?? null);
    const own = matches.find(row => row.peer === peer.id);
    if (own) return JSON.parse(own.data);
    const old = matches.find(row => !incidents?.replacementAllowed(row.peer, peer.id));
    return old ? { ...JSON.parse(old.data), originalPeerId: old.peer } : null;
  }
  const availablePeers = () => peers().filter(peer => !quarantineOf(peer));
  const suspended = 'Exchange with this hospital is suspended.';
  const checkActive = peer => {
    requireExchange();
    if (quarantineOf(peer)) fail(403, suspended);
  };
  // Cancel pending HTTP requests and streamed backup transfers at the same site
  // immediately. Re-check the database after awaits for other running processes.
  const exchanges = new Map();
  function exchangeSignal(peer) {
    checkActive(peer);
    if (!exchanges.has(peer.id)) exchanges.set(peer.id, new AbortController());
    return exchanges.get(peer.id).signal;
  }
  function cancelExchange(id) {
    exchanges.get(id)?.abort();
    exchanges.delete(id);
  }
  function quarantine(id, reference, user) {
    const decision = { at: Date.now(), by: user.id, reference: text(reference, 'Incident reference', 120) };
    transaction(() => {
      const peer = peerOf(id);
      if (!peer) fail(404, 'The partner hospital was not found.');
      if (quarantineOf(peer)) fail(409, suspended);
      db.prepare('INSERT INTO sync_quarantine VALUES (?,?,?,?)').run(id, peer.url, peer.registryCode ?? null, JSON.stringify(decision));
      incidents?.open(peer, decision);
      audit(change('sync.quarantined', 'system', id, 'admin', null, decision), user);
    });
    cancelExchange(id);
    return partners();
  }
  function clearance(id, reference, quarantinedAt, user) {
    reference = text(reference, 'Clearance reference', 120);
    transaction(() => {
      const peer = peerOf(id);
      if (!peer) fail(404, 'The partner hospital was not found.');
      const previous = quarantineOf(peer);
      if (!previous || previous.originalPeerId || previous.at !== quarantinedAt) fail(409, 'Review the current hospital isolation decision first.');
      if (!incidents) fail(409, 'An incident review is required before clearance.');
      incidents.clear(peer, previous, reference, user);
      db.prepare('DELETE FROM sync_quarantine WHERE peer=?').run(id);
      // Other core hospitals may have passed on locator changes that we skipped
      // while this site was isolated. Refresh directly even without a subscription.
      if (membership.enabled()) savePeer(id, { refreshLocator: true });
      audit(change('sync.cleared', 'system', id, 'admin', previous, { reference, at: Date.now(), by: user.id }), user);
    });
    return partners();
  }

  // Requests between hospitals carry the caller's id, the time and a signature over method, path, time and body; the answer
  // is signed over the same time and its own text, so an old answer cannot be replayed to a new request.
  // shortcut: stands in for X-Road, which would authenticate, sign and log the exchange between the hospitals' security servers.
  const signature = value => sign(null, Buffer.from(value), privateKey).toString('base64');
  const signedBy = (pem, value, given) => { try { return verifySignature(null, value, createPublicKey(pem), Buffer.from(String(given || ''), 'base64')); } catch { return false; } };
  const stamp = (method, path, time, body) => `${method}\n${path}\n${time}\n${body}`;
  db.exec('CREATE TABLE IF NOT EXISTS sync_receipts (digest TEXT PRIMARY KEY, expires BIGINT NOT NULL, rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE)');
  const expireReceipts = db.prepare('DELETE FROM sync_receipts WHERE expires < ?');
  const remember = db.prepare('INSERT INTO sync_receipts VALUES (?,?) ON CONFLICT DO NOTHING');
  let lastTime = 0;
  const requestTime = () => lastTime = Math.max(lastTime + 1, Date.now());
  function caller(req, url, body, membershipOnly = false) {
    const id = String(req.headers['x-ehis-peer'] || ''), time = Number(req.headers['x-ehis-time']);
    const peer = membershipOnly ? membership.known(id) : peerOf(id);
    if (!peer) fail(403, 'This hospital is not a partner of ours.');
    checkActive(peer);
    if (!(Math.abs(Date.now() - time) <= 5 * 60e3) || !signedBy(peer.publicKey, Buffer.from(stamp(req.method, url.pathname + url.search, time, body)), req.headers['x-ehis-signature'])) fail(401, 'The request is not signed by the partner hospital’s key.');
    const digest = createHash('sha256').update(id + stamp(req.method, url.pathname + url.search, time, body)).digest('hex');
    expireReceipts.run(Date.now());
    if (!remember.run(digest, time + 300000).changes) fail(401, 'The request is not signed by the partner hospital’s key.');
    return peer;
  }
  async function* bounded(stream, limit) {
    for await (const chunk of stream) {
      limit -= chunk.byteLength;
      if (limit < 0) throw new Error('Partner response exceeds the size limit.');
      yield chunk;
    }
  }
  async function responseText(response, limit = 16 * 1024 ** 2) {
    const chunks = [];
    if (response.body) for await (const chunk of bounded(response.body, limit)) chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
  }
  function answer(req, res, value) {
    const body = JSON.stringify(value);
    res.setHeader('X-EHIS-Signature', signature(`${req.headers['x-ehis-time']}\n${body}`));
    send(res, 200, body);
    return true;
  }
  // Null when the other hospital answers 404: it has nothing (or no longer anything) for this request.
  async function call(peer, method, path, body) {
    const membershipRequest = path.startsWith('/sync/membership?');
    const signal = exchangeSignal(peer);
    const stillPaired = () => !signal.aborted && !quarantineOf(peer) && (membershipRequest || peerOf(peer.id)?.publicKey === peer.publicKey);
    if (!stillPaired()) throw new Error('Hospital membership changed before the request.');
    const time = requestTime(), sent = body === undefined ? '' : JSON.stringify(body), url = new URL(peer.url + '/api/ehr' + path);
    const response = await fetch(url, { method, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), ...(body === undefined ? {} : { body: sent }),
      headers: { 'X-EHIS-Peer': identity.id, 'X-EHIS-Time': String(time), 'X-EHIS-Signature': signature(stamp(method, url.pathname + url.search, time, sent)), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) } });
    const received = await responseText(response);
    if (!stillPaired()) throw new Error('Hospital membership changed during the request.');
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${peer.name} answered with status ${response.status}.`);
    if (!signedBy(peer.publicKey, Buffer.from(`${time}\n${received}`), response.headers.get('x-ehis-signature'))) throw new Error(`The answer from ${peer.name} is not signed by its key.`);
    return JSON.parse(received);
  }

  // --- As the holder: another hospital asks for a patient's records and then follows the changes ---
  const logEnd = db.prepare('SELECT coalesce(max(seq),0) AS seq FROM sync_events');
  const sealedHead = db.prepare('SELECT seq, hash, sig FROM sync_events WHERE hash IS NOT NULL ORDER BY seq DESC LIMIT 1');
  // Sealed events for a partner: every locator entry, and the events of patients it follows that were written after it
  // received the patient's rows. `previous` lets the receiver check each event against its hash although it does not hold
  // the events in between.
  // Both halves are read by index (sync_events_locator, sync_events_patient), so a poll costs what it returns.
  const eventColumns = 'e.seq, e.epoch, e.tbl, e.key, e.patient_id, e.data, e.at, e.hash, (SELECT p.hash FROM sync_events p WHERE p.seq < e.seq ORDER BY p.seq DESC LIMIT 1) AS previous';
  const served = db.prepare(`SELECT * FROM (SELECT ${eventColumns} FROM sync_events e WHERE e.tbl = 'locator' AND e.seq > $after AND e.hash IS NOT NULL ORDER BY e.seq LIMIT ${pageSize})
    UNION ALL
    SELECT * FROM (SELECT ${eventColumns} FROM sync_subscriptions s JOIN sync_events e ON e.patient_id = s.patient_id AND e.seq > $after AND e.seq > (ehr_text(s.data,'$.fromSeq')::bigint)
      WHERE s.peer = $peer AND s.direction = 'in' AND (ehr_text(s.data,'$.until')::bigint) > $now AND e.hash IS NOT NULL ORDER BY e.seq LIMIT ${pageSize})
    ORDER BY seq LIMIT ${pageSize}`);
  function retireExpired(now) {
    return transaction(() => {
      expireReceipts.run(now);
      db.prepare(`DELETE FROM remote_rows WHERE NOT EXISTS (SELECT 1 FROM sync_subscriptions s
        WHERE s.peer=remote_rows.origin AND s.direction='out' AND s.patient_id=remote_rows.patient_id AND (ehr_text(s.data,'$.until')::bigint)>?)`).run(now);
      db.prepare("DELETE FROM sync_subscriptions WHERE (ehr_text(data,'$.until')::bigint)<=?").run(now);
      // A late pull under a live subscription still needs every change after its snapshot.
      const expired = db.prepare(`SELECT e.seq, e.epoch, e.at, e.hash,
          (SELECT p.hash FROM sync_events p WHERE p.seq<e.seq ORDER BY p.seq DESC LIMIT 1) AS previous
        FROM sync_events e WHERE e.patient_id<>'' AND e.hash IS NOT NULL AND e.at<?
          AND NOT EXISTS (SELECT 1 FROM sync_subscriptions s WHERE s.direction='in'
            AND s.patient_id=e.patient_id AND (ehr_text(s.data,'$.fromSeq')::bigint)<e.seq)
          AND NOT EXISTS (SELECT 1 FROM retention_decisions d WHERE d.patient_id=e.patient_id AND d.state='hold')
        ORDER BY e.seq`).all(new Date(now - subscriptionDays * 86400e3).toISOString());
      if (!expired.length) return 0;
      if (!verify().intact) throw new Error('Cannot retire entries from an inconsistent change log.');
      const retire = db.prepare("UPDATE sync_events SET tbl='retired', key='[]', patient_id='', data=NULL, retirement_sig=? WHERE seq=?");
      for (const row of expired) retire.run(signature(retirementProof(row.previous, row)), row.seq);
      return expired.length;
    });
  }
  function subscribe(peer, body) {
    fields(body, ['personalCode', 'reason', 'user', 'refresh']);
    fields(body.user, ['id', 'name', 'role']);
    const asker = { id: `${peer.id}:${text(body.user.id, 'The user', 80)}`, name: `${text(body.user.name, 'The user’s name', 80)} (${peer.name})`, role: text(body.user.role, 'The user’s role', 40) };
    if (!body.reason) fail(400, 'Choose a reason for access.');
    const record = knownCode(body.personalCode) && records(null, body.personalCode).find(item => item.patient.personalCode === body.personalCode);
    if (!record) fail(404, 'This hospital has no record of the patient.');
    const patientId = record.patient.id, existing = subscription(peer.id, 'in', patientId);
    // A refresh (after this hospital's data was replaced) renews nothing: it needs a subscription that still runs.
    if (body.refresh && !(existing?.until > Date.now())) fail(404, 'The subscription has ended.');
    return transaction(() => {
      // Logged here, where the record is kept: who at which hospital received it, and why.
      disclose(patientId, asker, 'shared', peer.name, body.reason);
      const fromSeq = logEnd.get().seq, until = body.refresh ? existing.until : Date.now() + subscriptionDays * 86400e3;
      writeSubscription.run(peer.id, 'in', patientId, JSON.stringify({ fromSeq, until, reason: body.reason, user: body.user, at: Date.now() }));
      // shortcut: every shared row is sent whatever the asker's role; apply the rules by role and document kind when the receiving screens exist.
      return { patientId, epoch: epochNow.get().epoch, seq: fromSeq, until, rows: snapshots.flatMap(statement => statement.all(patientId)) };
    });
  }
  // What this hospital has seen of a partner's log: the last signed head of each of its epochs, each countersigned here,
  // so the partner holds proof that the entry existed when this hospital saw it.
  const witnessText = (id, head) => `witness\n${id}\n${head.epoch}\n${head.seq}\n${head.hash}\n${head.at}`;
  const witnessedOf = peer => [...(peer.earlier || []), ...(peer.head ? [{ epoch: peer.epoch, seq: peer.head.seq, hash: peer.head.hash, sig: peer.head.sig, at: peer.headAt }] : [])]
    .map(head => ({ ...head, countersig: signature(witnessText(peer.id, head)) }));
  const hashAt = db.prepare('SELECT hash FROM sync_events WHERE seq=?'), ownEntry = db.prepare('SELECT 1 FROM sync_events WHERE seq=? AND hash=?');
  function eventsFor(peer, query) {
    const after = Number(query.get('after')), epoch = epochNow.get().epoch, head = sealedHead.get() ?? null, seenAt = Number(query.get('seen'));
    // seen: this hospital's hash at the entry the caller last saw as the head, for the caller to compare with what it kept.
    const witness = { locatorKey: locatorKeyId, witnessed: witnessedOf(peer), ...(Number.isSafeInteger(seenAt) && seenAt > 0 ? { seen: hashAt.get(seenAt)?.hash ?? null } : {}) };
    if (!Number.isSafeInteger(after) || after < 0) fail(400, 'The position in the change log is not valid.');
    // Another epoch than the caller's: this hospital's data was replaced, so the caller asks for the patients' rows again.
    if (Number(query.get('epoch')) !== epoch) return { epoch, events: [], through: 0, head, ...witness };
    const events = served.all({ peer: peer.id, after, now: Date.now() });
    return { epoch, events, through: events.length === pageSize ? events.at(-1).seq : Math.max(after, head?.seq ?? 0), head, ...witness };
  }

  // --- As the requester: ask the partners for a patient's records, keep what they send, follow the changes ---
  function validKey(value) {
    if (typeof value !== 'string' || value.length > 300) return false;
    try {
      const key = JSON.parse(value);
      return Array.isArray(key) && key.length > 0 && key.every(part => typeof part === 'string' || Number.isSafeInteger(part));
    } catch { return false; }
  }
  const validRows = (rows, tables = sharedTables) => Array.isArray(rows) && rows.every(row => tables.includes(row?.tbl) && validKey(row.key) && (row.data === null || typeof row.data === 'string'));
  const eventTables = [...sharedTables, 'locator'];
  // --- Core routing ---
  // Regional and central hospitals are the core of a network. They pull from every member and pass every locator entry
  // on in their own logs. Every other hospital pulls the member list and the locator from the core hospitals only, and
  // patient records from the hospital that holds them. When no core hospital answers, it pulls from every member again.
  // shortcut: every core hospital is asked at each pull; ask a few of them once a network has dozens.
  let routing = { mode: 'everyone', at: null }; // how the last pull chose whom to ask: everyone, core or fallback
  const hex = (value, length) => typeof value === 'string' && value.length === length && /^[a-f0-9]+$/.test(value);
  const position = (...values) => values.every(value => Number.isSafeInteger(value) && value >= 0);
  // What a locator event from a hospital says. Its key is [token] for an entry of its own, [token, hospital, epoch, seq]
  // for another hospital's entry it passes on, and [hospital, epoch, seq] when everything that hospital published
  // before that position is gone. Null for anything else.
  function locatorFact(entry, peer) {
    const key = JSON.parse(entry.key);
    if (key.length === 1 && hex(key[0], 64) && position(entry.epoch, entry.seq)) return { token: key[0], hospital: peer.id, epoch: entry.epoch, seq: entry.seq };
    if (key.length === 4 && hex(key[0], 64) && hex(key[1], 16) && position(key[2], key[3])) return { token: key[0], hospital: key[1], epoch: key[2], seq: key[3] };
    if (key.length === 3 && hex(key[0], 16) && position(key[1], key[2]) && entry.data === null) return { hospital: key[0], epoch: key[1], seq: key[2] };
    return null;
  }
  const learn = db.prepare(`INSERT INTO locator(token,hospital,epoch,seq) VALUES ($token,$hospital,$epoch,$seq)
    ON CONFLICT(token,hospital) DO UPDATE SET epoch=excluded.epoch, seq=excluded.seq WHERE (excluded.epoch, excluded.seq) > (locator.epoch, locator.seq)`);
  const unlearn = db.prepare('DELETE FROM locator WHERE token=$token AND hospital=$hospital AND (epoch, seq) <= ($epoch, $seq)');
  const unlearnBefore = db.prepare('DELETE FROM locator WHERE hospital=$hospital AND (epoch, seq) < ($epoch, $seq)');
  const logRelayed = db.prepare("INSERT INTO sync_events(epoch,tbl,key,patient_id,data) SELECT epoch,'locator',?,'',? FROM sync_state");
  // Keeps what was learned about another hospital's entry unless something newer is already known. A core hospital
  // writes each change into its own log, so the hospitals that pull from it learn it too.
  // shortcut: a core hospital is trusted to pass entries on unchanged; compare the core hospitals' logs before that trust is a risk.
  function note({ token, hospital, epoch, seq }, held, relay, always = false) {
    if (hospital === identity.id) return;
    const changed = token === undefined ? unlearnBefore.run({ hospital, epoch, seq }).changes : (held ? learn : unlearn).run({ token, hospital, epoch, seq }).changes;
    if (relay && (changed || always)) logRelayed.run(JSON.stringify(token === undefined ? [hospital, epoch, seq] : [token, hospital, epoch, seq]), held ? '{}' : null);
  }
  // The partner hospitals that published the patient, from this hospital's own copy of their entries.
  const located = db.prepare("SELECT hospital FROM locator WHERE token=? AND hospital<>''");
  const holders = personalCode => tokenOf(personalCode) ? located.all(tokenOf(personalCode)).map(row => peerOf(row.hospital)).filter(Boolean) : [];
  // The rows a hospital holds for the patient replace what was kept from it before.
  function keep(peer, patientId, received, asked) {
    if (!validRows(received.rows) || received.rows.some(row => row.data === null) || typeof received.patientId !== 'string' || !Number.isSafeInteger(received.seq) || !Number.isSafeInteger(received.epoch)) throw new Error(`The answer from ${peer.name} could not be read.`);
    transaction(() => {
      db.prepare('DELETE FROM remote_rows WHERE origin=? AND patient_id=?').run(peer.id, patientId);
      for (const row of received.rows) putRow.run(peer.id, row.tbl, row.key, patientId, row.data, received.seq);
      writeSubscription.run(peer.id, 'out', patientId, JSON.stringify({ ...asked, remotePatientId: received.patientId, until: received.until, at: Date.now() }));
    });
  }
  async function request(patientId, body, user) {
    requireExchange();
    fields(body, ['reason']);
    if (!body.reason || !Object.hasOwn(accessReasons, body.reason.kind)) fail(400, 'Choose a reason for access.');
    const record = records(patientId).find(item => item.patient.id === patientId);
    if (!record) fail(404, 'The patient was not found.');
    const personalCode = record.patient.personalCode;
    if (!knownCode(personalCode)) fail(409, 'Records can be requested from other hospitals only for a patient with a personal code.');
    const asked = { personalCode, reason: body.reason, user: { id: user.id, name: user.name, role: user.role } };
    // Only the hospitals the locator names are asked, so no other hospital learns that the patient is here. They are asked
    // at the same time: one slow hospital does not hold up the others' answers.
    const results = await Promise.all(holders(personalCode).map(async peer => {
      if (quarantineOf(peer)) return { id: peer.id, name: peer.name, status: 'quarantined' };
      try {
        const received = await call(peer, 'POST', '/sync/subscriptions', asked);
        checkActive(peer);
        if (received) keep(peer, patientId, received, asked);
        return { id: peer.id, name: peer.name, status: received ? 'received' : 'none', ...(received ? { rows: received.rows.length } : {}) };
      } catch (error) { return { id: peer.id, name: peer.name, status: 'unreachable', error: error.message }; }
    }));
    audit(change('outside.requested', 'patient', patientId, patientId, null, { reason: body.reason, hospitals: results.map(({ name, status }) => ({ name, status })) }), user);
    return { ...view(patientId), results };
  }
  // What the chart shows: the hospitals the locator names, per hospital followed when it was last heard from, then the
  // rows as received, each with its origin.
  function view(patientId, overview = false) {
    const source = peer => {
      const restriction = quarantineOf(peer);
      return { id: peer.id, name: peer.name, ...(restriction ? { quarantined: true, quarantinedAt: restriction.at } : {}) };
    };
    const counts = new Map(db.prepare('SELECT origin, count(*) AS n FROM remote_rows WHERE patient_id=? GROUP BY origin').all(patientId).map(row => [row.origin, row.n]));
    const payload = {
      ...(exchangeHeld ? { exchangeHeld } : {}),
      holders: holders(records(patientId).find(item => item.patient.id === patientId)?.patient.personalCode).map(source),
      sources: peers().map(peer => ({ peer, kept: subscription(peer.id, 'out', patientId) })).filter(item => item.kept).map(({ peer, kept }) => ({ ...source(peer), rowCount: counts.get(peer.id) ?? 0, requestedAt: kept.at, until: kept.until, lastPullAt: peer.lastPullAt ?? null, lastError: peer.lastError ?? null })),
    };
    if (!overview) payload.rows = db.prepare('SELECT origin, tbl, key, data FROM remote_rows WHERE patient_id=? ORDER BY origin, tbl, key').all(patientId).filter(row => validKey(row.key)).map(row => ({ origin: row.origin, table: row.tbl, key: JSON.parse(row.key), data: JSON.parse(row.data) }));
    return payload;
  }
  // What a partner says it saw of this hospital's log. Only heads this hospital signed and the partner countersigned count.
  // A head that is not in the log here means the log was rewritten or shortened, or restored from a backup that ends before it.
  function checkWitness(peer, witnessed) {
    const witness = (Array.isArray(witnessed) ? witnessed : []).slice(-11)
      .filter(head => head && Number.isSafeInteger(head.seq) && typeof head.hash === 'string' && signedBy(identity.publicKey, Buffer.from(head.hash, 'hex'), head.sig) && signedBy(peer.publicKey, Buffer.from(witnessText(identity.id, head)), head.countersig))
      .map(head => ({ epoch: head.epoch, seq: head.seq, hash: head.hash, at: head.at, countersig: head.countersig, held: Boolean(ownEntry.get(head.seq, head.hash)) }));
    const missing = list => (list || []).filter(head => !head.held).map(head => head.seq).join(','), now = missing(witness);
    if (now && now !== missing(peerOf(peer.id).witness)) event('sync.missing', null, { peer: peer.id, name: peer.name, seq: now });
    savePeer(peer.id, { witness });
  }
  // --- Staff settings ---
  // An account linked to a person is in the locator like a patient, so this hospital knows where else the person has
  // an account. At each pull it tells those hospitals when each section of the person's settings last changed here,
  // and they answer with the sections that changed later there. The newest wins, section by section; what counts as a
  // section, and what stays in one hospital, is in server/ehr-api.mjs.
  // shortcut: any hospital of the network that knows a person's personal code can ask for their settings; ask for proof
  // of employment (a signed statement from the person's sign-in) before the settings hold anything sensitive.
  const staffHolders = db.prepare("SELECT token, hospital FROM locator WHERE hospital<>'' AND token = ANY(?::text[])");
  // As the holder: the sections that are newer here than the caller says it has.
  function staffSettingsFor(peer, body) {
    fields(body, ['staff']);
    if (!Array.isArray(body.staff) || body.staff.length > pageSize || !body.staff.every(item => Array.isArray(item) && item.length === 2 && hex(item[0], 64) && item[1] && typeof item[1] === 'object')) fail(400, 'The staff settings request could not be read.');
    const own = staffTokens(), asked = body.staff.filter(([token]) => own.has(token)), kept = staff.of(asked.map(([token]) => own.get(token)));
    const newer = asked.map(([token, times]) => [token, Object.fromEntries(Object.entries(kept.get(own.get(token)) ?? {}).filter(([name, section]) => !(section.at <= times[name])))]).filter(([, sections]) => Object.keys(sections).length);
    // Logged here, where the settings are kept: which hospital received whose.
    if (newer.length) event('sync.settingsSent', null, { peer: peer.id, name: peer.name, userIds: newer.map(([token]) => own.get(token)) });
    return { staff: newer };
  }
  // As the asker. Only hospitals that published one of this hospital's linked staff are asked, at the same time.
  async function pullStaffSettings(skip) {
    const own = staffTokens(), shared = new Map();
    if (own.size) for (const row of staffHolders.all([...own.keys()])) shared.set(row.hospital, [...(shared.get(row.hospital) ?? []), row.token]);
    await Promise.all(availablePeers().filter(peer => shared.has(peer.id) && !skip.has(peer.id)).map(async peer => {
      let error = null;
      try {
        for (let tokens = shared.get(peer.id); tokens.length; tokens = tokens.slice(pageSize)) {
          const part = tokens.slice(0, pageSize), kept = staff.of(part.map(token => own.get(token)));
          const times = token => Object.fromEntries(Object.entries(kept.get(own.get(token)) ?? {}).map(([name, section]) => [name, section.at]));
          const received = await call(peer, 'POST', '/sync/staff-settings', { staff: part.map(token => [token, times(token)]) });
          checkActive(peer);
          if (!Array.isArray(received?.staff) || !received.staff.every(item => Array.isArray(item) && part.includes(item[0]) && item[1] && typeof item[1] === 'object')) throw new Error(`The answer from ${peer.name} could not be read.`);
          for (const [token, sections] of received.staff) staff.apply(own.get(token), sections);
        }
      } catch (failure) { error = failure.message; }
      // Kept apart from lastError: outside the core this may be the only request this hospital sends there.
      if ((peerOf(peer.id)?.staffSettingsError ?? null) !== error) savePeer(peer.id, { staffSettingsError: error });
    }));
  }

  // The scheduled pull: from every partner, its locator entries and the events of the patients followed there since the last pull.
  const dropLocated = db.prepare('DELETE FROM locator WHERE hospital=?');
  // A new member copies the current index from each origin. Keep the log position from
  // BEFORE the first page so concurrent publications and withdrawals are replayed.
  const snapshot = db.prepare("SELECT token FROM locator WHERE hospital='' AND token>? ORDER BY token LIMIT " + pageSize);
  const passedOn = db.prepare("SELECT hospital, token, epoch, seq FROM locator WHERE hospital<>'' AND (hospital, token) > (?, ?) ORDER BY hospital, token LIMIT " + pageSize);
  // seq: the head of the hospital's log seen before the first page. The copied entries count as published there, and
  // whatever it published earlier and is not in the copy is gone.
  async function copyLocator(peer, epoch, seq, relay) {
    const read = async (query, list) => {
      const page = await call(peer, 'GET', '/sync/locator?' + query);
      if (page?.epoch !== epoch || page.locatorKey !== locatorKeyId || !Array.isArray(page[list]) || page[list].length > pageSize) throw new Error('Invalid or outdated locator snapshot.');
      return page[list];
    };
    for (let after = ''; ;) {
      const tokens = await read('after=' + after, 'tokens');
      if (!tokens.every((token, index) => hex(token, 64) && token > (index ? tokens[index - 1] : after))) throw new Error('Invalid or outdated locator snapshot.');
      transaction(() => {
        checkActive(peer);
        for (const token of tokens) note({ token, hospital: peer.id, epoch, seq }, true, relay);
      });
      if (tokens.length < pageSize) break;
      after = tokens.at(-1);
    }
    transaction(() => note({ hospital: peer.id, epoch, seq }, false, relay, true));
    // A core hospital also has the other hospitals' entries.
    if (!isCore(peer)) return;
    for (let last = ['', '']; ;) {
      const entries = await read(`passedOn=1&hospital=${last[0]}&after=${last[1]}`, 'entries');
      if (!entries.every((entry, index) => Array.isArray(entry) && hex(entry[0], 16) && hex(entry[1], 64) && position(entry[2], entry[3]) &&
        [entry[0], entry[1]].join() > (index ? entries[index - 1] : last).slice(0, 2).join())) throw new Error('Invalid or outdated locator snapshot.');
      transaction(() => {
        checkActive(peer);
        const allowed = new Set(availablePeers().map(site => site.id));
        for (const [hospital, token, at, order] of entries) {
          if (allowed.has(hospital)) note({ token, hospital, epoch: at, seq: order }, true, relay);
        }
      });
      if (entries.length < pageSize) return;
      last = entries.at(-1);
    }
  }
  async function pull() {
    if (exchangeHeld) return holdMessage;
    let events = 0, failed = 0;
    // Apply decisions before any clinical pull, including revocations and key changes.
    const unavailable = new Set();
    const members = async peer => {
      if (!peerOf(peer.id)) return;
      try { await membership.pull(peer); }
      catch (error) {
        unavailable.add(peer.id);
        savePeer(peer.id, { lastError: error.message, lastErrorAt: Date.now() });
      }
    };
    // The core hospitals this hospital relies on: none when it is one of them, or when the network has none.
    const hubs = () => membership.enabled() && !isCore(membership.known(identity.id)) ? availablePeers().filter(isCore) : [];
    // They are asked at the same time, so hospitals that are down delay the fallback by one timeout, not one each.
    if (hubs().length) await Promise.all(hubs().map(members));
    else if (membership.enabled()) for (const peer of availablePeers()) await members(peer);
    const core = hubs(), fallback = core.length > 0 && core.every(peer => unavailable.has(peer.id));
    if (fallback) for (const peer of availablePeers().filter(peer => !isCore(peer))) await members(peer);
    routing = { mode: fallback ? 'fallback' : core.length ? 'core' : 'everyone', at: Date.now() };
    // A core hospital passes on what it learns; the member list just read says whether this is one.
    const relay = membership.enabled() && isCore(membership.known(identity.id));
    for (const peer of peers()) {
      for (const kept of following(peer.id)) if (!(kept.until > Date.now())) unfollow(peer.id, kept.patientId);
      if (quarantineOf(peer)) continue;
      if (unavailable.has(peer.id)) { failed++; continue; }
      const follows = following(peer.id);
      // Outside the core only a hospital where a patient is followed is asked.
      if (routing.mode === 'core' && !isCore(peer) && !follows.length && !peer.refreshLocator) continue;
      try {
        for (let renewed = false; ;) {
          const { epoch = 0, seq = 0, head = null, headAt, earlier = [], refreshLocator } = peerOf(peer.id);
          const page = await call(peer, 'GET', `/sync/events?after=${seq}&epoch=${epoch}${head ? `&seen=${head.seq}` : ''}`);
          checkActive(peer);
          if (!page || !validRows(page.events, eventTables) || page.events.some(entry => entry.tbl === 'locator' && !locatorFact(entry, peer)) || !Number.isSafeInteger(page.through) || !Number.isSafeInteger(page.epoch)) throw new Error(`The answer from ${peer.name} could not be read.`);
          if (page.locatorKey !== locatorKeyId) throw new Error(`${peer.name} uses a different locator key.`);
          if (page.head && (!Number.isSafeInteger(page.head.seq) || !signedBy(peer.publicKey, Buffer.from(String(page.head.hash), 'hex'), page.head.sig))) throw new Error(`The change log of ${peer.name} is not signed by its key.`);
          checkWitness(peer, page.witnessed);
          if (page.epoch !== epoch) {
            // The first pull, or the other hospital replaced its data (a restore or a reset): what is kept from it is
            // fetched again, and its locator entries are read from the start of its log.
            if (renewed) throw new Error(`The answer from ${peer.name} could not be read.`);
            renewed = true;
            for (const kept of follows) {
              const asked = { personalCode: kept.personalCode, reason: kept.reason, user: kept.user };
              const received = await call(peer, 'POST', '/sync/subscriptions', { ...asked, refresh: true });
              if (received) keep(peer, kept.patientId, received, asked); else unfollow(peer.id, kept.patientId);
            }
            // The last head seen in the epoch that ended is kept: it shows the other hospital where its restored log ends.
            const ended = head ? [...earlier, { epoch, seq: head.seq, hash: head.hash, sig: head.sig, at: headAt }].slice(-10) : earlier;
            if (membership.enabled()) await copyLocator(peer, page.epoch, page.head?.seq ?? 0, relay);
            transaction(() => {
              if (!membership.enabled()) dropLocated.run(peer.id);
              savePeer(peer.id, { epoch: page.epoch, seq: membership.enabled() ? page.head?.seq ?? 0 : 0, head: page.head, headAt: Date.now(), earlier: ended, lastPullAt: Date.now(), lastError: null, refreshLocator: undefined });
            });
            continue;
          }
          // Within an epoch a log only grows: the entry seen as its head last time must still be there, unchanged.
          if (head && page.seen !== head.hash) throw Object.assign(new Error(`The change log of ${peer.name} no longer holds entry ${head.seq} as it was seen here. It was rewritten or shortened.`), { event: 'sync.rewritten' });
          const local = new Map(follows.map(kept => [kept.remotePatientId, kept.patientId]));
          for (const entry of page.events) if (chainHash(entry.previous, entry) !== entry.hash) throw new Error(`An event from ${peer.name} does not match its hash.`);
          if (refreshLocator) await copyLocator(peer, page.epoch, page.head?.seq ?? 0, relay);
          transaction(() => {
            checkActive(peer);
            const allowed = new Set(availablePeers().map(site => site.id));
            for (const entry of page.events) {
              if (entry.tbl === 'locator') {
                const fact = locatorFact(entry, peer);
                if (allowed.has(fact.hospital)) note(fact, entry.data !== null, relay);
                continue;
              }
              const patientId = local.get(entry.patient_id);
              if (!patientId) continue;
              if (entry.data === null) dropRow.run(peer.id, entry.tbl, entry.key); else putRow.run(peer.id, entry.tbl, entry.key, patientId, entry.data, entry.seq);
            }
            // The signed head is kept as received: later steps compare it with what other hospitals saw.
            savePeer(peer.id, { seq: page.through, head: page.head, headAt: Date.now(), lastPullAt: Date.now(), lastError: null, refreshLocator: undefined });
          });
          events += page.events.length;
          if (page.events.length < pageSize) break;
        }
      } catch (error) {
        failed++;
        const known = peerOf(peer.id)?.lastError === error.message;
        savePeer(peer.id, { lastError: error.message, lastErrorAt: Date.now() });
        if (error.event && !known) event(error.event, null, { peer: peer.id, name: peer.name, detail: error.message });
      }
    }
    await pullStaffSettings(unavailable);
    // What a core hospital passes on is served once it is sealed.
    if (relay) seal();
    return `${events} events received${failed ? `, ${failed} hospitals not reached` : ''}${fallback ? '; no core hospital answered, so every hospital was asked' : ''}.`;
  }

  // --- Backups kept by partner hospitals ---
  // A backup is encrypted (AES-256-GCM) with a key only this hospital has, and stored at partner hospitals as a file they
  // cannot read. Everything is streamed, so a large backup does not hold up other requests on either side.
  // shortcut: the key sits next to the database; a copy must be kept outside the hospital's network by hand, or the copies at partners cannot be opened after the site is lost.
  const backupKeyPath = databasePath === ':memory:' ? null : `${databasePath}.backup-key`;
  let backupSecret = process.env.EHR_BACKUP_KEY;
  if (!backupSecret && backupKeyPath) {
    backupSecret = privateKeyFile(backupKeyPath, () => randomBytes(32).toString('hex'));
  }
  backupSecret = (backupSecret ?? randomBytes(32).toString('hex')).trim();
  if (backupSecret.length < 32) throw new Error('The backup key must be at least 32 characters.');
  const backupKey = createHash('sha256').update(backupSecret).digest(), backupMagic = Buffer.from('EHISBK1\n');
  const backupName = /^ehr-\d{8}-\d{6}(?:-\d+)?\.pgbackup$/; // the names server/ehr-ops.mjs gives its backups
  const setting = (name, fallback) => { const value = Number(process.env[name]); return process.env[name] !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback; };
  // To how many partners each backup goes, how many copies a partner may keep here, and how large one may be.
  const backupCopies = setting('EHR_BACKUP_COPIES', 2), heldCopies = 2, heldLimit = setting('EHR_PARTNER_BACKUP_MAX_MB', 2048) * 1024 * 1024;
  const heldDirectory = backupDirectory && path.join(backupDirectory, 'partners');
  const sealText = value => { const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', backupKey, iv); return Buffer.concat([iv, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64'); };
  const openText = sealed => { const bytes = Buffer.from(String(sealed), 'base64'), decipher = createDecipheriv('aes-256-gcm', backupKey, bytes.subarray(0, 12)).setAuthTag(bytes.subarray(-16)); return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString('utf8'); };
  // File layout: the magic, a 12-byte IV, the ciphertext, the 16-byte tag. Returns the SHA-256 of the sealed file.
  async function sealFile(source, target) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', backupKey, iv), hash = createHash('sha256'), out = createWriteStream(target);
    const write = async chunk => { hash.update(chunk); if (!out.write(chunk)) await once(out, 'drain'); };
    await write(Buffer.concat([backupMagic, iv]));
    for await (const chunk of createReadStream(source)) await write(cipher.update(chunk));
    await write(Buffer.concat([cipher.final(), cipher.getAuthTag()]));
    out.end();
    await once(out, 'finish');
    return hash.digest('hex');
  }
  // Fails when the file was changed or was sealed with another key: the tag covers every byte.
  async function openFile(source, target) {
    const size = statSync(source).size, header = Buffer.alloc(20), tag = Buffer.alloc(16), handle = openSync(source, 'r');
    try { readSync(handle, header, 0, 20, 0); readSync(handle, tag, 0, 16, Math.max(0, size - 16)); } finally { closeSync(handle); }
    if (size < 37 || !header.subarray(0, 8).equals(backupMagic)) throw new Error('Not a sealed backup.');
    await pipeline(createReadStream(source, { start: 20, end: size - 17 }), createDecipheriv('aes-256-gcm', backupKey, header.subarray(8)).setAuthTag(tag), createWriteStream(target));
  }
  // After each backup (server/ehr-ops.mjs calls this without waiting): seal it once and send it to the first partners.
  // shortcut: one request carries the whole copy, so the receiving web server's request timeout (5 minutes by default in Node) bounds its size on a slow link; send it in parts when backups outgrow that.
  async function sendBackup(manifest) {
    if (exchangeHeld) return;
    // Core hospitals first: they are the ones built to be reachable.
    const all = availablePeers(), targets = [...all.filter(isCore), ...all.filter(peer => !isCore(peer))].slice(0, backupCopies);
    if (!targets.length || !backupDirectory || !backupName.test(manifest?.name || '')) return;
    const source = path.join(backupDirectory, manifest.name), sealed = source + '.sealed';
    try {
      const sha256 = await sealFile(source, sealed), size = statSync(sealed).size, sealedManifest = sealText(JSON.stringify(manifest));
      for (const peer of targets) {
        if (!db.isOpen || peerOf(peer.id)?.publicKey !== peer.publicKey || quarantineOf(peer)) continue;
        // The server may have been closed while the copy travelled.
        const record = backup => { if (db.isOpen) savePeer(peer.id, { backup: { ...peerOf(peer.id)?.backup, ...backup } }); };
        try {
          const time = requestTime(), url = new URL(`${peer.url}/api/ehr/sync/backups/${manifest.name}`);
          const response = await fetch(url, { method: 'PUT', redirect: 'error', body: Readable.toWeb(createReadStream(sealed)), duplex: 'half', signal: AbortSignal.any([exchangeSignal(peer), AbortSignal.timeout(30 * 60e3)]),
            headers: { 'X-EHIS-Peer': identity.id, 'X-EHIS-Time': String(time), 'X-EHIS-Signature': signature(stamp('PUT', url.pathname, time, sha256)), 'X-EHIS-Body-SHA256': sha256, 'X-EHIS-Backup-Manifest': sealedManifest, 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) } });
          await response.body?.cancel();
          if (!response.ok) throw new Error(`${peer.name} answered with status ${response.status}.`);
          record({ name: manifest.name, at: Date.now(), error: null });
        } catch (error) { record({ error: error.message, errorAt: Date.now() }); }
      }
    } finally { rmSync(sealed, { force: true }); }
  }
  // As the keeper: a partner's sealed backup arrives. The newest copies are kept, each up to the size limit.
  const heldBy = peer => (peer.held || []).filter(item => existsSync(path.join(heldDirectory, peer.id, item.name)));
  async function holdBackup(req, url, name) {
    const declared = String(req.headers['x-ehis-body-sha256'] || ''), sealedManifest = String(req.headers['x-ehis-backup-manifest'] || '');
    const peer = caller(req, url, declared);
    if (!heldDirectory) fail(409, 'This hospital keeps no backups for partners.');
    if (!/^[a-f0-9]{64}$/.test(declared) || !sealedManifest || sealedManifest.length > 12000) fail(400, 'The backup copy could not be read.');
    const directory = path.join(heldDirectory, peer.id), file = path.join(directory, name), partial = file + '.partial';
    mkdirSync(directory, { recursive: true });
    const hash = createHash('sha256');
    let size = 0, refused = null;
    try {
      await pipeline(req, async function* (source) {
        for await (const chunk of source) {
          if ((size += chunk.length) > heldLimit) throw (refused = [413, 'The backup copy is larger than this hospital keeps for a partner.']);
          hash.update(chunk);
          yield chunk;
        }
      }, createWriteStream(partial), { signal: exchangeSignal(peer) });
      if (hash.digest('hex') !== declared) throw (refused = [400, 'The backup copy did not arrive whole.']);
      // The partner may have been removed while its copy was arriving.
      if (!peerOf(peer.id)) throw (refused = [403, 'This hospital is not a partner of ours.']);
      checkActive(peer);
      renameSync(partial, file);
    } catch (error) {
      rmSync(partial, { force: true });
      if (refused) fail(...refused);
      throw error;
    }
    const held = [...heldBy(peerOf(peer.id)).filter(item => item.name !== name), { name, size, sha256: declared, at: Date.now(), manifest: sealedManifest }];
    for (const old of held.splice(0, Math.max(0, held.length - heldCopies))) rmSync(path.join(directory, old.name), { force: true });
    savePeer(peer.id, { held });
    return { name, size };
  }
  // As the owner: what the partners keep, and bringing one copy back as an ordinary backup that can be restored.
  async function partnerBackups() {
    requireExchange();
    return { partners: await Promise.all(availablePeers().map(async peer => {
      try {
        const answer = await call(peer, 'GET', '/sync/backups');
        return { id: peer.id, name: peer.name, copies: (answer?.held || []).map(item => { try { const { createdAt, reason } = JSON.parse(openText(item.manifest)); return { name: item.name, sizeBytes: item.size, storedAt: item.at, createdAt, reason }; } catch { return { name: item.name, sizeBytes: item.size, storedAt: item.at, unreadable: true }; } }) };
      } catch (error) { return { id: peer.id, name: peer.name, copies: [], error: error.message }; }
    })) };
  }
  async function fetchBackup(body, user) {
    fields(body, ['peer', 'name']);
    const peer = peerOf(String(body.peer || ''));
    if (!peer) fail(404, 'The partner hospital was not found.');
    checkActive(peer);
    if (!backupDirectory) fail(409, 'A temporary schema has no backups.');
    if (!backupName.test(body.name || '')) fail(404, 'The backup was not found.');
    const file = path.join(backupDirectory, body.name), sealed = file + '.fetched', partial = file + '.partial';
    if (existsSync(file)) fail(409, 'This backup is already here.');
    const active = exchangeSignal(peer);
    let listing;
    try { listing = await call(peer, 'GET', '/sync/backups'); }
    catch { fail(active.aborted ? 409 : 502, active.aborted ? suspended : 'The other hospital did not send the backup list.'); }
    const item = listing?.held?.find(entry => entry.name === body.name);
    if (!item) fail(404, 'The backup was not found.');
    mkdirSync(backupDirectory, { recursive: true });
    try {
      const time = requestTime(), url = new URL(`${peer.url}/api/ehr/sync/backups/${body.name}`);
      const signal = AbortSignal.any([active, AbortSignal.timeout(30 * 60e3)]);
      const response = await fetch(url, { redirect: 'error', signal, headers: { 'X-EHIS-Peer': identity.id, 'X-EHIS-Time': String(time), 'X-EHIS-Signature': signature(stamp('GET', url.pathname, time, '')) } });
      if (!response.ok || !response.body) { await response.body?.cancel(); fail(502, 'The other hospital did not send the backup.'); }
      await pipeline(bounded(response.body, heldLimit), createWriteStream(sealed), { signal });
      // The copy needs no signature from the keeper: it opens only if it is byte for byte what this hospital sealed.
      let manifest;
      try { await openFile(sealed, partial); manifest = openText(item.manifest); } catch { fail(409, 'The copy could not be opened: it was changed, or it was sealed with another backup key.'); }
      signal.throwIfAborted();
      checkActive(peer);
      renameSync(partial, file);
      writeFileSync(file + '.json', manifest);
    } catch (error) {
      if (active.aborted) fail(409, suspended);
      throw error;
    } finally { rmSync(sealed, { force: true }); rmSync(partial, { force: true }); }
    audit(change('sync.backupFetched', 'system', body.name, 'admin', null, { name: body.name, from: peer.name }), user);
    return { name: body.name, from: peer.name };
  }

  // --- Partners: an administrator pairs this hospital with another by its address and its id, told through another channel ---
  const partners = () => ({ identity, routing, exchangeHeld, peers: peers().map(({ publicKey, head, headAt, earlier, held, witness, ...peer }) => {
    const quarantine = quarantineOf(peer);
    return { ...peer, quarantine, quarantined: Boolean(quarantine), following: following(peer.id).length,
    // What the partner saw of this hospital's log (held: the entry is in the log here), and the copies kept here for it.
      witness: (witness || []).map(({ epoch, seq, at, held }) => ({ epoch, seq, at, held })), holding: (held || []).length };
  }) });
  async function discover(address, id) {
    if (!/^[a-f0-9]{16}$/.test(id || '') || id === identity.id) fail(400, 'Give the other hospital’s id: 16 characters shown in its own partner list.');
    checkActive({ id });
    let found;
    try { found = JSON.parse(await responseText(await fetch(address + '/api/ehr/sync/identity', { redirect: 'error', signal: AbortSignal.timeout(15000) }), 65536)); } catch { fail(502, 'The other hospital did not answer at this address.'); }
    // The id is a fingerprint of the key, so the key received from the address is the one the administrator was told about.
    let matches = false;
    try { matches = fingerprint(createPublicKey(found.publicKey)) === id; } catch { /* not a key */ }
    if (!matches) fail(409, 'The hospital at this address has a different id. Check the id with the other hospital.');
    return { id, url: address, name: address, publicKey: found.publicKey, locatorKey: found.locatorKey };
  }
  function manualOnly() {
    if (membership.enabled()) fail(409, 'The signed member list controls partner hospitals.');
  }
  async function addPeer(body, user) {
    manualOnly();
    fields(body, ['name', 'url', 'id']);
    const name = text(body.name, 'The hospital’s name', 60), address = text(body.url, 'The address', 200).replace(/\/+$/, '');
    if (!/^https?:\/\/[^\s/]+$/.test(address)) fail(400, 'Give the address as http(s)://host[:port].');
    if (typeof body.id === 'string') checkActive(peerOf(body.id) || { id: body.id });
    const found = await discover(address, body.id);
    manualOnly();
    checkActive(peerOf(body.id) || { id: body.id });
    if (found.locatorKey !== locatorKeyId) fail(409, 'The other hospital uses a different locator key. Copy the locator key from one hospital to the other.');
    const before = peerOf(body.id);
    writePeer.run(body.id, JSON.stringify({ ...before, id: body.id, name, url: address, publicKey: found.publicKey, addedBy: user.id, addedAt: Date.now() }));
    audit(change('sync.partnerAdded', 'system', body.id, 'admin', before ? { name: before.name, url: before.url } : null, { name, url: address }), user);
    return partners();
  }
  function forget(id) {
    cancelExchange(id);
    for (const table of ['remote_rows WHERE origin', 'sync_subscriptions WHERE peer', 'locator WHERE hospital', 'sync_peers WHERE id']) db.prepare(`DELETE FROM ${table}=?`).run(id);
  }
  function removePeer(id, user) {
    manualOnly();
    const before = peerOf(id);
    if (!before) fail(404, 'The partner hospital was not found.');
    transaction(() => forget(id));
    if (heldDirectory) rmSync(path.join(heldDirectory, id), { recursive: true, force: true });
    audit(change('sync.partnerRemoved', 'system', id, 'admin', { name: before.name, url: before.url }, null), user);
    return partners();
  }

  const membership = createMembership(db, { identity, privateKey, signature, signedBy, fingerprint, fail, fields, text, transaction, discover, call,
    checkUnpaired() { if (peers().length) fail(409, 'Remove manually paired hospitals before enrolling.'); },
    auditChange: (action, hash, detail, user) => audit(change(action, 'system', hash, 'admin', null, detail), user),
    activate({ members, key, keyId }) {
      // Called inside the same transaction that stores the votes. Preserve cursors,
      // witness records and subscriptions for unchanged partners.
      for (const peer of peers()) if (!key || !members.has(peer.id) || peer.id === identity.id) forget(peer.id);
      if (key) for (const { id, url, name, publicKey, level, registryCode } of members.values()) {
        if (id === identity.id) continue;
        const before = peerOf(id);
        writePeer.run(id, JSON.stringify({ addedAt: Date.now(), ...before, id, url, name, publicKey, level, registryCode }));
      }
      const rotate = key && db.prepare('SELECT locator_key_id FROM sync_state').get().locator_key_id !== keyId;
      if (rotate) {
        db.exec('DELETE FROM locator');
        db.prepare('UPDATE sync_state SET epoch=epoch+1, locator_key_id=?').run(keyId);
      }
      // Only switch the in-memory key after COMMIT. The signed log holds our encrypted
      // envelope across restarts, so no plaintext key needs to be copied or rewritten.
      return () => {
        if (!key || key === locatorKey) return;
        locatorKey = key;
        identity.locatorKey = locatorKeyId = keyId;
        tokens.clear();
        publishedEpoch = null;
        stale = true;
        if (rotate) rebuild();
      };
    },
  });

  async function handle(req, res, route, url, user) {
    // Between hospitals: no sign-in, the signature names the caller.
    if (route.startsWith('/sync/')) requireExchange();
    if (req.method === 'GET' && route === '/sync/identity') { send(res, 200, identity); return true; }
    if (req.method === 'GET' && route === '/sync/membership') {
      const peer = caller(req, url, '', true);
      return answer(req, res, membership.page(Number(url.searchParams.get('after')), peer.id));
    }
    if (req.method === 'GET' && route === '/sync/locator') {
      caller(req, url, '');
      const after = url.searchParams.get('after') || '', page = { epoch: epochNow.get().epoch, locatorKey: locatorKeyId };
      // passedOn: the other hospitals' entries this hospital holds, each with its position in that hospital's log.
      if (url.searchParams.get('passedOn')) return answer(req, res, { ...page, entries: passedOn.all(url.searchParams.get('hospital') || '', after).map(row => [row.hospital, row.token, row.epoch, row.seq]) });
      return answer(req, res, { ...page, tokens: snapshot.all(after).map(row => row.token) });
    }
    if (req.method === 'POST' && route === '/sync/subscriptions') { const body = await json(req); return answer(req, res, subscribe(caller(req, url, JSON.stringify(body)), body)); }
    if (req.method === 'POST' && route === '/sync/staff-settings') { const body = await json(req); return answer(req, res, staffSettingsFor(caller(req, url, JSON.stringify(body)), body)); }
    if (req.method === 'GET' && route === '/sync/events') return answer(req, res, eventsFor(caller(req, url, ''), url.searchParams));
    if (req.method === 'GET' && route === '/sync/backups') return answer(req, res, { held: heldBy(caller(req, url, '')) });
    const copy = route.match(/^\/sync\/backups\/([^/]+)$/);
    if (copy && backupName.test(copy[1]) && req.method === 'PUT') {
      try { return answer(req, res, await holdBackup(req, url, copy[1])); }
      catch (error) {
        // The entire request body may already be buffered when the disk write is
        // cancelled. Finish the HTTP response if the sender is still waiting.
        if (error.name === 'AbortError' || error.code === 'ECONNRESET') {
          if (!res.destroyed) res.writeHead(409, { Connection: 'close' }).end();
          return true;
        }
        throw error;
      }
    }
    if (copy && req.method === 'GET') {
      const peer = caller(req, url, ''), item = heldBy(peer).find(entry => entry.name === copy[1]);
      if (!item) fail(404, 'The backup was not found.');
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': item.size, 'Cache-Control': 'no-store' });
      try { await pipeline(createReadStream(path.join(heldDirectory, peer.id, item.name)), res, { signal: exchangeSignal(peer) }); }
      catch (error) {
        if (error.name !== 'AbortError' && error.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
        if (!res.destroyed) res.destroy();
      }
      return true;
    }
    // For this hospital's own staff.
    const admin = route === '/admin/sync' || route.startsWith('/admin/sync/'), outside = route.match(/^\/patients\/([^/]+)\/outside-records$/);
    if (!admin && !outside) return false;
    if (!user) fail(401, 'Sign in to continue.');
    if (admin) {
      if (!isAdmin(user)) fail(403, 'Only administrators can manage partner hospitals.');
      const removal = route.match(/^\/admin\/sync\/peers\/([a-f0-9]{16})\/remove$/);
      const restriction = route.match(/^\/admin\/sync\/peers\/([a-f0-9]{16})\/(quarantine|clearance)$/);
      const decision = route.match(/^\/admin\/sync\/membership\/(request|bootstrap|propose|approve|join)$/);
      if (req.method === 'GET' && route === '/admin/sync') send(res, 200, partners());
      else if (req.method === 'GET' && route === '/admin/sync/membership') send(res, 200, membership.status());
      else if (req.method === 'POST' && decision) send(res, 200, await membership.admin(decision[1], await json(req), user));
      else if (req.method === 'POST' && route === '/admin/sync/peers') send(res, 200, await addPeer(await json(req), user));
      else if (req.method === 'POST' && restriction) {
        const body = await json(req), isolate = restriction[2] === 'quarantine';
        fields(body, isolate ? ['reference'] : ['reference', 'quarantinedAt']);
        send(res, 200, isolate ? quarantine(restriction[1], body.reference, user) : clearance(restriction[1], body.reference, body.quarantinedAt, user));
      }
      else if (req.method === 'POST' && removal) { await json(req); send(res, 200, removePeer(removal[1], user)); }
      else if (req.method === 'GET' && route === '/admin/sync/backups') send(res, 200, await partnerBackups());
      else if (req.method === 'POST' && route === '/admin/sync/backups') send(res, 200, await fetchBackup(await json(req), user));
      else return false;
      return true;
    }
    if (!['GET', 'POST'].includes(req.method)) return false;
    if (!allows(user, 'exchangeData')) fail(403, 'You do not have permission to exchange patient data.');
    if (!user.baseRoles?.length || !canRead(user, outside[1])) fail(403, 'Open this patient’s chart with a reason for access first.');
    const payload = req.method === 'GET' ? view(outside[1], url.searchParams.get('overview') === '1') : await request(outside[1], await json(req), user);
    if (payload.rows) {
      payload.rows = reviewRows(user, payload.rows, { clinical: url.searchParams.get('review') === '1' });
      disclose(outside[1], user, 'outside', null, undefined, { origins: payload.sources.map(source => source.id) });
    }
    send(res, 200, payload);
    return true;
  }
  return { retireExpired, storage: protectedStorage(backupKey), keyPaths: [keyPath, locatorPath, backupKeyPath].filter(Boolean), identity, seal, verify, handle, pull,
    // The linked staff accounts changed: their entries are published or withdrawn at the next sealing.
    staffChanged() { stale = true; }, sendBackup, partners, quarantine, clearance, outsidePatientIds };
}
