import { medicationFrequency } from '../ehr/medication-frequency.js';
import { completed, profile, requestGroup as routeGroup } from './ehr-profile.mjs';
// r2 Operations: health check and metrics, the System view (status, sessions, jobs, database, backups, archiving,
// retention, alerts, maintenance notice), the environment guard, configuration export/import and in-app documentation.
import { identifier } from './ehr-postgres.mjs';
import { readWorkflows, workflowManual } from './ehr-workflows.mjs';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, rmSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { defaultSettings, settingDefinitions, settingError } from '../ehr/settings.js';
import { checkCatalogue, catalogues } from '../ehr/or-icu.js';
import { departments } from '../ehr/wards.js';
import { allows, permissionDefinitions } from '../ehr/permissions.js';
import { isAdmin } from '../ehr/care-teams.js';
import { showsReports } from '../ehr/navigation.js';
import { mayCompileNote } from '../ehr/note-access.js';
import { getDemoNow, tallinnDate, tallinnTimeToISO, addDays } from '../ehr/model.js';
import { createRetention } from './ehr-retention.mjs';
import { legacyStorage } from './ehr-legacy-storage.mjs';
import { createReports } from './ehr-reports.mjs';
import { logTables } from './ehr-security.mjs';
import { pauseSync, resumeSyncInNewEpoch, syncTables } from './ehr-sync.mjs';
import { h } from '../ehr/views.js';
import { plainText } from '../ehr/rich-text.js';
import { translate, recordText } from '../ehr/i18n.js';

const repository = fileURLToPath(new URL('../', import.meta.url));
export const version = JSON.parse(readFileSync(path.join(repository, 'package.json'), 'utf8')).version;
const hour = 3600e3, day = 24 * hour;
export const environments = ['development', 'test', 'preproduction', 'demo', 'production'];
export function downtimeHtml(snapshot, user, language = 'en') {
  const css = 'body{font:15px system-ui;margin:32px;max-width:1000px;color:#17233a}h1{font-size:24px}h2{font-size:20px}p{white-space:pre-wrap}section{border-top:2px solid #778;margin-top:28px;padding-top:12px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #889;padding:8px;text-align:left}td{height:44px}article{margin:12px 0}@media print{body{margin:0}section{break-before:page}}';
  const styleHash = createHash('sha256').update(css).digest('base64');
  const tr = key => h(translate(language, key));
  const records = snapshot.records.filter(record => !record.restricted);
  const patients = records.map(record => {
    const patient = record.patient;
    const medicines = (record.medications || []).filter(item => ['Active', 'Scheduled', 'Paused'].includes(item.status)).map(item => `<li>${h(recordText(item.name, language))} ${h(item.dose)} · ${h(recordText(item.route, language))} · ${h(medicationFrequency(item, language))} · ${h(recordText(item.status, language))}${item.infusion ? ` · ${h(item.infusion.rate)} ${h(item.infusion.unit)}${item.infusion.additives?.length ? ' · ' + h(item.infusion.additives.map(additive => `${additive.id} ${additive.amount}`).join(', ')) : ''}` : ''}</li>`).join('');
    const notes = (record.notes || []).filter(item => item.status !== 'Voided' && mayCompileNote(item)).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, 3).map(item => `<article><strong>${h(item.author)} · ${h(item.time)}</strong><p>${h(plainText(item.body))}</p></article>`).join('');
    return `<section><h2>${h(patient.name)} · ${h(patient.id)}</h2><p>${tr('Personal identification code')}: ${h(patient.personalCode)} · ${tr('Date of birth')}: ${h(patient.dob)} · ${h(patient.location.ward || patient.location.clinic || patient.location.setting)} ${h(patient.location.bed || '')}</p><h3>${tr('Allergies')}</h3><p>${h((patient.allergies || []).map(value => recordText(value, language)).join('; ') || translate(language, 'No known drug allergies'))}</p><h3>${tr('Medications')}</h3><ul>${medicines}</ul><h3>${tr('Recent entries (up to three)')}</h3>${notes}<h3>${tr('Paper downtime record')}</h3><table><thead><tr><th>${tr('Time of event')}</th><th>${tr('Staff member')}</th><th>${tr('Findings, care and medicines actually given')}</th><th>${tr('Signature')}</th></tr></thead><tbody>${Array.from({ length: 4 }, () => '<tr><td>&nbsp;</td><td></td><td></td><td></td></tr>').join('')}</tbody></table></section>`;
  }).join('');
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'sha256-${styleHash}'"><title>${tr('Read-only downtime snapshot')}</title><style>${css}</style></head><body><h1>${tr('Read-only downtime snapshot')}</h1><p>${tr('Clinical cutoff')}: ${h(snapshot.now || getDemoNow())}<br>${tr('Generated')}: ${h(new Date().toISOString())}<br>${tr('Prepared by')}: ${h(user.name)}</p><p>${tr('Verify the cutoff time and patient identity before use. This file never refreshes itself.')}</p><ol><li>${tr('During an outage, print the paper record and record event time, staff identity, findings and medicines given.')}</li><li>${tr('After recovery, refresh the live chart and reconcile orders. Use the pencil beside the note author to set the original date and time, and keep the paper source.')}</li></ol>${patients || `<p>${tr('No accessible patient charts.')}</p>`}</body></html>`;
}
export const defaultOpsConfig = {
  backupIntervalHours: 1, backupKeepDays: 30,
  retention: { clinicalYears: 30, accessLogYears: 10, sessionDays: 30, alertDays: 90 },
  archiveRules: [],
  alerts: { errorThreshold: 5, slowRequestMs: 2000, webhookUrl: '', email: '' },
  notice: '',
  exportTemplates: [],
};
export const exportSectionIds = ['patient', 'diagnoses', 'notes', 'medications', 'results', 'events', 'imaging'];
// Documents served by the in-app Help, in the order they are listed.
export const documents = [
  { id: 'manual', file: 'docs/kasutusjuhend.md', language: 'et', title: 'User manual' },
  { id: 'workflows', language: 'et', title: 'Workflow guide' },
  { id: 'technical', file: 'docs/tehniline-kirjeldus.md', language: 'et', title: 'Technical description' },
  { id: 'features', file: 'ehr/README.md', language: 'en', title: 'Feature guide' },
  { id: 'database', file: 'docs/ehr-database.md', language: 'en', title: 'Database description' },
  { id: 'changelog', file: 'CHANGELOG.md', language: 'en', title: 'Release notes' },
];
// Tables Restore leaves alone: sign-ins and the monitoring state describe the running system, not the data.
// Sealed logs are append-only (r1-security): a restore rewinds the records, never who did what.
// Only the clinical change log rewinds, in a new epoch. Preserve membership, votes,
// current peer cursors and their cache together so a restore cannot re-admit a former member.
const keptOnRestore = ['privacy_requests', 'retention_decisions', 'archive_cleanup', 'archive_moves', 'sessions', 'portal_sessions', 'profiles', 'recent_charts', 'ai_chats', 'staff_access', 'role_definitions', 'app_settings', 'ai_secrets', 'ai_usage', 'ops_alerts', 'ops_meta', 'ops_config', ...syncTables.filter(table => table !== 'sync_events'), ...logTables];
// Configuration that follows from one environment to another without patient data.
const configurationTables = ['app_settings', 'or_config', 'staff_access', 'teams', 'ops_config'];
const backupPattern = /^ehr-\d{8}-\d{6}(?:-\d+)?\.pgbackup$/;
const statusClass = code => `${String(code)[0]}xx`;
const percentile = (values, share) => { if (!values.length) return 0; const sorted = values.toSorted((a, b) => a - b); return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)]; };
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

// Returns the reason a configuration is refused, or null when it is valid.
export function opsConfigError(config) {
  const keys = Object.keys(defaultOpsConfig);
  if (!config || typeof config !== 'object' || Object.keys(config).some(key => !keys.includes(key)) || keys.some(key => !(key in config))) return 'Send the complete operations configuration.';
  if (!integer(config.backupIntervalHours, 0, 168)) return 'Back up every 0 to 168 hours (0 turns scheduled backups off).';
  if (!integer(config.backupKeepDays, 1, 3650)) return 'Keep backups for 1 to 3650 days.';
  const retention = config.retention || {};
  if (Object.keys(retention).sort().join() !== Object.keys(defaultOpsConfig.retention).sort().join()) return 'Send every retention period.';
  if (!integer(retention.clinicalYears, 30, 100)) return 'Keep clinical records for 30 to 100 years.';
  if (!integer(retention.accessLogYears, 1, 100)) return 'Keep the chart access log for 1 to 100 years.';
  if (!integer(retention.sessionDays, 1, 365)) return 'Keep expired sign-ins for 1 to 365 days.';
  if (!integer(retention.alertDays, 1, 3650)) return 'Keep monitoring alerts for 1 to 3650 days.';
  if (!Array.isArray(config.archiveRules) || config.archiveRules.length > 20) return 'Add at most 20 archiving rules.';
  for (const rule of config.archiveRules) {
    if (!rule || typeof rule !== 'object' || Object.keys(rule).sort().join() !== 'icd10Prefix,id,monthsAfterClosure') return 'An archiving rule could not be read.';
    if (typeof rule.id !== 'string' || !/^[\w-]{1,20}$/.test(rule.id)) return 'An archiving rule could not be read.';
    if (typeof rule.icd10Prefix !== 'string' || !/^([A-Z]\d{0,2}(\.\d{0,2})?)?$/.test(rule.icd10Prefix)) return 'Enter an ICD-10 code start such as I50 or Z, or leave it empty for every code.';
    if (!integer(rule.monthsAfterClosure, 0, 1200)) return 'Archive 0 to 1200 months after the case closed.';
  }
  if (new Set(config.archiveRules.map(rule => rule.id)).size !== config.archiveRules.length) return 'An archiving rule could not be read.';
  const alerts = config.alerts || {};
  if (Object.keys(alerts).sort().join() !== Object.keys(defaultOpsConfig.alerts).sort().join()) return 'Send every alert setting.';
  if (!integer(alerts.errorThreshold, 1, 1000)) return 'Alert after 1 to 1000 server errors in five minutes.';
  if (!integer(alerts.slowRequestMs, 100, 60000)) return 'Alert on requests slower than 100 to 60000 ms.';
  if (typeof alerts.webhookUrl !== 'string' || (alerts.webhookUrl && !/^https?:\/\/[^\s]{3,200}$/.test(alerts.webhookUrl))) return 'Enter a web address starting with http:// or https://, or leave it empty.';
  if (typeof alerts.email !== 'string' || (alerts.email && !/^[^\s@]{1,64}@[^\s@]{1,120}\.[^\s@]{2,20}$/.test(alerts.email))) return 'Enter a valid e-mail address, or leave it empty.';
  if (typeof config.notice !== 'string' || config.notice.length > 300 || /[\u0000-\u001f\u007f]/.test(config.notice)) return 'The maintenance notice must contain at most 300 characters on one line.';
  if (!Array.isArray(config.exportTemplates) || config.exportTemplates.length > 20) return 'Save at most 20 export templates.';
  for (const template of config.exportTemplates) {
    if (!template || typeof template !== 'object' || Object.keys(template).sort().join() !== 'anonymise,id,name,sections') return 'An export template could not be read.';
    if (typeof template.id !== 'string' || !/^[\w-]{1,20}$/.test(template.id) || typeof template.name !== 'string' || !template.name.trim() || template.name.length > 40 || typeof template.anonymise !== 'boolean') return 'An export template could not be read.';
    if (!Array.isArray(template.sections) || !template.sections.length || template.sections.some(id => !exportSectionIds.includes(id)) || new Set(template.sections).size !== template.sections.length) return 'Choose at least one known section for the template.';
  }
  return null;
}

export function createOps(db, { background = true, readablePatients, storage, roles, disclose, databasePath, fail, fields, text, json, send, change, audit, checkpoint, pruneLog, currentTime, nextId, chartBatches, clinicalWorkspace, searchScope, people, notice, runWithClock = callback => callback(), resetDemo, openIncidents, retireSync, syncPull, afterBackup }) {
  db.exec(`CREATE TABLE IF NOT EXISTS ops_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS ops_config (id BIGINT PRIMARY KEY CHECK(id = 1), data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS ops_alerts (id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, data TEXT NOT NULL CHECK(data IS JSON), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS retention_decisions (patient_id TEXT NOT NULL, encounter_id TEXT NOT NULL, state TEXT NOT NULL, PRIMARY KEY(patient_id,encounter_id), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS archive_cleanup (file TEXT PRIMARY KEY, rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);
    CREATE TABLE IF NOT EXISTS archived_encounters (patient_id TEXT NOT NULL, encounter_id TEXT NOT NULL, data TEXT NOT NULL CHECK(data IS JSON), PRIMARY KEY(patient_id, encounter_id), rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE);`);
  // Environment guard: a database remembers the environment it was created for and refuses to open in another one.
  const requested = process.env.EHR_ENVIRONMENT;
  const stored = db.prepare("SELECT value FROM ops_meta WHERE key='environment'").get()?.value;
  const refused = requested && !environments.includes(requested) ? `EHR_ENVIRONMENT must be one of: ${environments.join(', ')}.`
    : requested && stored && requested !== stored ? `This database belongs to the ${stored} environment and cannot be opened as ${requested}.` : null;
  // The API is not created, so its connection is closed here and the file is not left locked.
  if (refused) { db.close(); throw new Error(refused); }
  if (!stored) db.prepare("INSERT INTO ops_meta (key,value) VALUES ('environment',?)").run(requested || 'development');
  // Unset means development: production is chosen on purpose, because it refuses the demo sign-in stand-ins.
  const environment = stored || requested || 'development';

  const memory = databasePath === ':memory:';
  const dataDirectory = memory ? null : path.dirname(path.resolve(databasePath));
  const backupDirectory = memory ? null : path.resolve(process.env.EHR_BACKUP_DIR || path.join(dataDirectory, 'backups'));
  const archiveDirectory = memory ? null : path.join(dataDirectory, 'archive');
  const loadReportFile = process.env.EHR_LOAD_REPORT || path.join(repository, '.local-data', 'ehr-load-report.json');
  const readConfig = db.prepare('SELECT data FROM ops_config WHERE id=1');
  const writeConfig = db.prepare('INSERT INTO ops_config (id,data) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
  const config = () => ({ ...structuredClone(defaultOpsConfig), ...JSON.parse(readConfig.get()?.data || '{}') });
  const insertAlert = db.prepare('INSERT INTO ops_alerts (data) VALUES (?)');
  const readAlerts = db.prepare('SELECT id, data FROM ops_alerts ORDER BY id DESC LIMIT 50');
  const readArchived = db.patientRows('archived_encounters', { key: 'patient_id', columns: ['patient_id', 'encounter_id', 'data'], ordered: false });
  const saveArchived = db.prepare('INSERT INTO archived_encounters (patient_id,encounter_id,data) VALUES (?,?,?) ON CONFLICT(patient_id,encounter_id) DO NOTHING');
  const reports = createReports(db, { fail, fields, text: (value, label, max) => { if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) fail(400, `${label} must contain 1 to ${max} valid characters.`); return value.trim(); }, change, audit, currentTime, nextId });

  // --- Metrics: request counts, durations and errors per route group, kept in memory since the start ---
  const started = Date.now();
  const buckets = [50, 100, 250, 500, 1000, 2000, 5000, 10000];
  const metrics = { groups: new Map(), histogram: new Array(buckets.length + 1).fill(0), count: 0, sum: 0, errors: [], lastBackup: null, backups: { ok: 0, failed: 0 } };
  function observe(req, res, route) {
    const data = profile(), begin = data?.started ?? performance.now();
    res.on('finish', () => record(req.method, route, res.statusCode, performance.now() - begin, data));
  }
  function record(method, route, status, ms, data) {
    const key = `${method} ${routeGroup(route)}`;
    if (!metrics.groups.has(key)) metrics.groups.set(key, { method, group: routeGroup(route), statuses: {}, count: 0, sum: 0, max: 0, samples: [] });
    const group = metrics.groups.get(key);
    if (data) {
      const { started, ...values } = data;
      group.cost ||= {};
      for (const [label, value] of Object.entries(values)) group.cost[label] = (group.cost[label] || 0) + value;
      if (completed.hasSubscribers) completed.publish({ key, ms, status, ...values });
    }
    group.count++; group.sum += ms; group.max = Math.max(group.max, ms);
    group.statuses[statusClass(status)] = (group.statuses[statusClass(status)] || 0) + 1;
    group.samples.push(ms); if (group.samples.length > 500) group.samples.shift();
    metrics.count++; metrics.sum += ms;
    metrics.histogram[buckets.findIndex(limit => ms <= limit) === -1 ? buckets.length : buckets.findIndex(limit => ms <= limit)]++;
    // The minimum configurable alert threshold is 100 ms.
    if (status < 500 && ms <= 100) return;
    const { alerts } = config();
    if (status >= 500) {
      const now = Date.now();
      metrics.errors = [...metrics.errors.filter(at => at > now - 5 * 60e3), now];
      if (metrics.errors.length >= alerts.errorThreshold) raise('errors', { count: metrics.errors.length, minutes: 5 });
    }
    if (ms > alerts.slowRequestMs && !routeGroup(route).startsWith('ops/')) raise('slow', { route: `${method} ${routeGroup(route)}`, ms: Math.round(ms) });
  }

  // --- Alerts: stored, shown in the System view and "delivered" to the configured channels (demo: not sent) ---
  function raise(kind, params, severity = 'warning') {
    const recent = readAlerts.all().map(row => JSON.parse(row.data)).find(item => item.kind === kind && !item.acknowledged && Date.parse(item.at) > Date.now() - 15 * 60e3);
    if (recent) return;
    const { alerts } = config();
    const channels = ['In-app', ...(alerts.webhookUrl ? [`Webhook ${alerts.webhookUrl}`] : []), ...(alerts.email ? [`E-mail ${alerts.email}`] : [])];
    insertAlert.run(JSON.stringify({ kind, params, severity, at: new Date().toISOString(), acknowledged: false, channels }));
  }
  const alertList = () => readAlerts.all().map(row => ({ id: Number(row.id), ...JSON.parse(row.data) }));

  const untilNightly = (now = Date.now()) => {
    const at = date => Date.parse(tallinnTimeToISO(`${date}T02:00`));
    const today = at(tallinnDate(now));
    return (today > now ? today : at(addDays(tallinnDate(now), 1))) - now;
  };

  // --- Backups: online PostgreSQL snapshots, verified and described by a manifest ---
  const jobs = {
    backup: { id: 'backup', label: 'Scheduled backup', interval: () => config().backupIntervalHours * hour, run: () => createBackup('Scheduled') },
    maintenance: { id: 'maintenance', label: 'Archiving and retention', interval: () => day, run: () => maintenance() },
    monitor: { id: 'monitor', label: 'Backup age check', interval: () => 10 * 60e3, run: () => checkBackupAge() },
    // Changes to patients this hospital follows at partner hospitals (server/ehr-sync.mjs). EHR_SYNC_INTERVAL is in seconds; 0 turns it off.
    ...(syncPull ? { sync: { id: 'sync', label: 'Pull from other hospitals', interval: () => (process.env.EHR_SYNC_INTERVAL === undefined ? 60 : Number(process.env.EHR_SYNC_INTERVAL) || 0) * 1000, run: () => syncPull() } } : {}),
    // The shared demo starts each day from the seed data: the interval runs to the next 02:00 in Tallinn, a time every day has (clocks change at 03:00 and 04:00).
    ...(environment === 'demo' && resetDemo ? { demoReset: { id: 'demoReset', label: 'Nightly demo reset', interval: untilNightly, run: () => resetDemo('Nightly demo reset') } } : {}),
  };
  for (const job of Object.values(jobs)) Object.assign(job, { running: false, paused: false, lastRun: null, lastResult: null, lastError: null, nextRun: Date.now() + job.interval(), cancel: false });
  const review = createRetention(db, { archiveDirectory, config, fail, fields, text, change, audit, readablePatients, currentTime, people, notice });
  const legacy = legacyStorage(db, { storage, environment, dataDirectory, archiveDirectory, backupDirectory, backupPattern, inspect });
  function inspectBytes(bytes) {
    const snapshot = JSON.parse(bytes.toString('utf8'));
    if (snapshot.format !== 'ehis-postgresql-1' || !snapshot.tables?.ops_meta) throw Error('Invalid PostgreSQL backup.');
    const tables = Object.fromEntries(Object.entries(snapshot.tables).map(([name, rows]) => {
      identifier(name);
      if (!Array.isArray(rows)) throw Error('Invalid table in backup.');
      return [name, rows.length];
    }));
    return { snapshot, integrity: 'ok', tables, sourceEnvironment: snapshot.tables.ops_meta.find(row => row.key === 'environment')?.value };
  }
  function inspect(file) { return inspectBytes(readFileSync(file)); }
  // shortcut: hashes the whole file in memory; stream it when backups grow beyond a few hundred MB.
  const fileHash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
  function backupFile(name) {
    if (!backupDirectory) fail(409, 'A temporary schema has no backups.');
    if (!backupPattern.test(name || '')) fail(404, 'The backup was not found.');
    const file = path.join(backupDirectory, name);
    if (!existsSync(file) || !existsSync(file + '.json')) fail(404, 'The backup was not found.');
    let manifest;
    try { manifest = JSON.parse(readFileSync(file + '.json', 'utf8')); }
    catch { return { file, manifest: {}, authenticated: false }; }
    const { signature, ...metadata } = manifest ?? {};
    const authenticated = metadata.name === name && storage().sign(metadata) === signature;
    return { file, manifest: { ...metadata, signature }, authenticated };
  }
  function listBackups() {
    if (!backupDirectory || !existsSync(backupDirectory)) return [];
    return readdirSync(backupDirectory).filter(name => backupPattern.test(name) && existsSync(path.join(backupDirectory, name + '.json')))
      .flatMap(name => {
        try { const item = backupFile(name); return item.authenticated ? [item.manifest] : []; }
        catch { return []; }
      }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async function backupJob(work) {
    if (!backupDirectory) fail(409, 'A temporary schema cannot be backed up.');
    const job = jobs.backup;
    if (job.running) fail(409, 'A backup is already running.');
    job.running = true; job.cancel = false;
    try {
      return await db.withClient(async client => {
        // The dedicated connection owns the lock until both files are published.
        await client.query("SELECT pg_advisory_lock(hashtext($1),hashtext('backup'))", [db.schema]);
        if (job.cancel) throw Error('The backup was cancelled.');
        return work(client);
      });
    } catch (error) {
      if (!job.cancel) { metrics.backups.failed++; raise('backupFailed', { error: error.message }, 'critical'); }
      throw error;
    } finally { job.running = false; job.cancel = false; }
  }
  function createBackup(reason, user = null) {
    return backupJob(async client => {
      const now = new Date(), begin = performance.now();
      const snapshot = await db.snapshot(() => jobs.backup.cancel, client);
      return publishBackup(snapshot, reason, user, now, begin);
    });
  }
  function publishBackup(snapshot, reason, user, now, begin) {
    mkdirSync(backupDirectory, { recursive: true });
    const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    let name = `ehr-${stamp}.pgbackup`;
    for (let index = 2; existsSync(path.join(backupDirectory, name)); index++) name = `ehr-${stamp}-${index}.pgbackup`;
    const file = path.join(backupDirectory, name);
    const raw = Buffer.from(JSON.stringify(snapshot));
    const { integrity, tables } = inspectBytes(raw);
    writeFileSync(file, storage().encrypt(name, raw), { flag: 'wx', mode: 0o600 });
    const manifest = { name, createdAt: now.toISOString(), reason, createdBy: user?.id || 'System', encryption: 'AES-256-GCM', environment, version, sizeBytes: statSync(file).size, sha256: fileHash(file), integrity, tables, ms: Math.round(performance.now() - begin) };
    manifest.signature = storage().sign(manifest);
    writeFileSync(file + '.json', JSON.stringify(manifest, null, 2));
    metrics.lastBackup = manifest; metrics.backups.ok++;
    // Copies for partner hospitals are sent after the backup, without making it wait for them.
    if (afterBackup) Promise.resolve().then(() => afterBackup(manifest)).catch(error => console.error('EHR backup copy for partners failed:', error));
    return manifest;
  }
  function verifyBackup(name) {
    const { file, manifest, authenticated } = backupFile(name);
    const checks = { hash: authenticated && fileHash(file) === manifest.sha256 };
    if (checks.hash) {
      try {
        const { integrity, tables } = inspectBytes(storage().decrypt(name, readFileSync(file)));
        checks.integrity = integrity === 'ok';
        checks.rows = JSON.stringify(tables) === JSON.stringify(manifest.tables);
      } catch { checks.integrity = false; }
    }
    return { name, ok: Object.values(checks).every(Boolean) && Object.keys(checks).length === 3, checks };
  }
  // Point-in-time restore inside one transaction: every table except the kept ones takes the backup's rows, and the
  // row counts are compared with the manifest before committing, so a damaged backup changes nothing.
  async function restoreBackup(name, user) {
    review.guardRestore();
    const verified = verifyBackup(name);
    if (!verified.ok) fail(409, 'The backup failed verification and was not restored.');
    const { file, manifest } = backupFile(name);
    const bytes = readFileSync(file);
    if (createHash('sha256').update(bytes).digest('hex') !== manifest.sha256) fail(409, 'The backup failed verification and was not restored.');
    const { snapshot, sourceEnvironment } = inspectBytes(storage().decrypt(name, bytes));
    if (sourceEnvironment !== environment) fail(409, 'The backup belongs to a different environment.');
    const safety = await backupJob(() => {
      db.exec('BEGIN');
      try {
        db.exec("SELECT pg_advisory_xact_lock(hashtext(current_schema()),hashtext('clinical'))");
        const now = new Date(), begin = performance.now();
        const current = db.lockedSnapshot();
        review.guardRestore();
        const copy = publishBackup(current, 'Before restoring ' + name, user, now, begin);
        const restorable = Object.keys(current.tables).filter(table => !keptOnRestore.includes(table));
        // Keep identifiers referenced by retained review and consent records reserved across a restore.
        const reserved = db.prepare("SELECT name,value FROM sequences WHERE name IN ('patient','encounter','charts','workspace_revision')").all();
        const currentChoices = db.prepare("SELECT id, data FROM interop_rows WHERE ehr_text(data,'$.kind')='consents'").all();
        db.exec('DELETE FROM portal_sessions');
        db.exec(pauseSync);
        for (const table of restorable) {
          const rows = snapshot.tables[table];
          if (!rows || rows.length !== manifest.tables[table]) throw Error('Missing or damaged table ' + table);
          db.exec('DELETE FROM ' + identifier(table));
          db.loadRows(table, rows);
          if (db.prepare('SELECT count(*) AS n FROM ' + identifier(table)).get().n !== rows.length) throw Error('Table did not match backup.');
        }
        const reserve = db.prepare('INSERT INTO sequences(name,value) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=greatest(sequences.value,excluded.value)');
        for (const sequence of reserved) reserve.run(sequence.name, sequence.value);
        // A backup can contain the same patient counters as a different
        // snapshot cached by another worker. Advance both shared epochs.
        db.exec(`INSERT INTO sequences(name,value) VALUES ('charts',1),('workspace_revision',1)
          ON CONFLICT(name) DO UPDATE SET value=sequences.value+1`);
        const keepChoice = db.prepare('INSERT INTO interop_rows(id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data');
        for (const choice of currentChoices) keepChoice.run(choice.id, choice.data);
        legacy.repairReferences();
        review.applyErasures();
        db.exec(resumeSyncInNewEpoch);
        db.exec('COMMIT');
        return copy;
      } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
    });
    review.cleanup();
    audit(change('system.restored', 'system', name, 'admin', { safetyBackup: safety.name }, { restoredFrom: name, createdAt: manifest.createdAt }), user);
    raise('restored', { name, safety: safety.name }, 'info');
    return { restored: name, safetyBackup: safety.name };
  }
  function checkBackupAge() {
    const hours = config().backupIntervalHours;
    if (!hours || !backupDirectory) return 'Scheduled backups are off.';
    const latest = metrics.lastBackup?.createdAt || listBackups()[0]?.createdAt;
    const age = latest ? Date.now() - Date.parse(latest) : Date.now() - started;
    if (age > 2 * hours * hour) { raise('backupOverdue', { hours: Math.round(age / hour) }, 'critical'); return 'Backup overdue.'; }
    return 'Backups are current.';
  }

  // --- Archiving and retention ---
  // Closed encounters matching a rule are written to an archive file and marked archived; they stay readable in the chart.
  function archive() {
    const rules = config().archiveRules;
    if (!rules.length) return 0;
    const now = Date.parse(getDemoNow()), done = new Set(readArchived.all().map(row => `${row.patient_id}|${row.encounter_id}`));
    let count = 0;
    for (const snapshot of chartBatches()) for (const record of snapshot.records) {
      for (const encounter of record.encounters) {
        if (encounter.status !== 'Completed' || !encounter.end || done.has(`${record.patient.id}|${encounter.id}`)) continue;
        const months = (now - Date.parse(encounter.end)) / (30.44 * day);
        const codes = (record.diagnoses || []).filter(item => item.encounterId === encounter.id).map(item => item.code);
        const rule = rules.find(item => months >= item.monthsAfterClosure && (!item.icd10Prefix || codes.some(code => code.startsWith(item.icd10Prefix))));
        if (!rule) continue;
        let file = null;
        if (archiveDirectory) {
          const extract = { patient: record.patient, encounter, diagnoses: codes, notes: record.notes.filter(item => item.encounterId === encounter.id), events: record.events.filter(item => item.encounterId === encounter.id), archivedAt: new Date().toISOString(), rule };
          file = path.join(archiveDirectory, randomBytes(16).toString('hex') + '.enc');
          mkdirSync(path.dirname(file), { recursive: true });
          writeFileSync(file, storage().encrypt(path.basename(file), JSON.stringify(extract)), { mode: 0o600, flag: 'wx' });
        }
        saveArchived.run(record.patient.id, encounter.id, JSON.stringify({ archivedAt: currentTime(), ruleId: rule.id, icd10Prefix: rule.icd10Prefix, monthsAfterClosure: rule.monthsAfterClosure, file: file && path.relative(dataDirectory, file) }));
        count++;
      }
    }
    return count;
  }
  function maintenance() {
    const { retention, backupKeepDays } = config(), now = Date.now();
    const year = 365.25 * day;
    const result = {
      archived: archive(),
      syncPayloads: retireSync(now),
      security: pruneLog('security_events', "ehr_text(data,'$.at') < ?", now - retention.accessLogYears * year),
      audit: pruneLog('audit', "coalesce((ehr_text(data,'$.recordedAt')::bigint),ehr_epoch(ehr_text(data,'$.time'))*1000,?) < ? AND NOT EXISTS (SELECT 1 FROM retention_decisions d WHERE d.state='hold' AND d.patient_id=audit.patient_id)", now, now - retention.clinicalYears * year),
      // Only legacy drafts lack the note identities needed to recheck access after the chart changes.
      summaries: Number(db.prepare("DELETE FROM ai_summaries WHERE ehr_text(data,'$.noteIds') IS NULL AND coalesce((ehr_text(data,'$.savedAt')::bigint),ehr_epoch(ehr_text(data,'$.createdAt'))*1000) < ?").run(now - day).changes),
      notifications: Number(db.prepare("DELETE FROM notification_outbox WHERE coalesce((ehr_text(data,'$.queuedAt')::bigint),ehr_epoch(ehr_text(data,'$.at'))*1000) < ?").run(now - retention.alertDays * day).changes),
      portalSessions: Number(db.prepare('DELETE FROM portal_sessions WHERE expires_at <= ?').run(now).changes),
      clinicalReviewDue: review.count(), pendingArchiveFiles: review.cleanup(),
      sessions: Number(db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now - retention.sessionDays * day).changes),
      accessLog: pruneLog('chart_access', "(ehr_text(data,'$.seenAt')::bigint) < ? AND NOT EXISTS (SELECT 1 FROM retention_decisions d WHERE d.state='hold' AND d.patient_id=chart_access.patient_id)", now - retention.accessLogYears * 365.25 * day),
      alerts: Number(db.prepare("DELETE FROM ops_alerts WHERE ehr_text(data,'$.at') < ?").run(new Date(now - retention.alertDays * day).toISOString()).changes),
      backups: 0,
    };
    // The newest backup is always kept.
    for (const item of listBackups().slice(1)) {
      if (Date.parse(item.createdAt) < now - backupKeepDays * day) {
        rmSync(path.join(backupDirectory, item.name), { force: true }); rmSync(path.join(backupDirectory, item.name + '.json'), { force: true });
        result.backups++;
      }
    }
    return result;
  }
  function applyTo(records) {
    const marks = new Map(readArchived.all().map(row => [`${row.patient_id}|${row.encounter_id}`, JSON.parse(row.data)]));
    if (!marks.size) return;
    for (const record of records) for (const encounter of record.encounters) { const mark = marks.get(`${record.patient.id}|${encounter.id}`); if (mark) encounter.archived = mark; }
  }

  // --- Jobs: a timer starts due jobs; administrators run, pause, resume or cancel them ---
  const runJob = job => runWithClock(async () => {
    job.running = job.id !== 'backup' ? true : job.running;
    job.lastRun = new Date().toISOString();
    try { const result = await job.run(); job.lastResult = result; job.lastError = null; return result; }
    catch (error) { job.lastError = error.message; throw error; }
    finally { if (job.id !== 'backup') job.running = false; job.nextRun = Date.now() + job.interval(); }
  });
  const timer = setInterval(() => {
    for (const job of Object.values(jobs)) {
      if (job.paused || job.running || !job.interval() || Date.now() < job.nextRun) continue;
      runJob(job).catch(() => {});
    }
  }, 30e3);
  if (background) timer.unref();
  else clearInterval(timer);
  const jobList = () => Object.values(jobs).map(({ id, label, running, paused, lastRun, lastResult, lastError, nextRun, interval }) => ({ id, label, running, paused, lastRun, lastResult, lastError, intervalMinutes: Math.round(interval() / 60e3), nextRun: interval() ? new Date(nextRun).toISOString() : null }));

  // --- Database information ---
  // Size and row counts come from the catalog and statistics: exact sizes stat every relation file and exact
  // counts scan every table, which took tens of seconds on a busy host while status blocked all other requests.
  function schemaSize() {
    const { size, version } = db.prepare(`SELECT (coalesce(sum(c.relpages),0) + coalesce(sum(t.relpages),0))::bigint * current_setting('block_size')::bigint AS size,
      current_setting('server_version') AS version
      FROM pg_class c LEFT JOIN pg_class t ON t.oid=c.reltoastrelid WHERE c.relnamespace=current_schema()::regnamespace`).get();
    return { size, version };
  }
  function databaseInfo() {
    const { size, version } = schemaSize();
    const tables = db.prepare('SELECT relname AS name, n_live_tup AS rows FROM pg_stat_user_tables WHERE schemaname=current_schema() ORDER BY relname').all();
    return { path: db.schema, files: [{ name: db.schema, sizeBytes: size }], tables, version, backupDirectory };
  }
  function health() {
    const begin = performance.now();
    let database = 'ok';
    try { db.prepare('SELECT 1').get(); } catch { database = 'failing'; }
    const latest = metrics.lastBackup?.createdAt || listBackups()[0]?.createdAt || null;
    return { status: database === 'ok' ? 'ok' : 'failing', version, environment, uptimeSeconds: Math.round((Date.now() - started) / 1000), checks: { database: { status: database, latencyMs: Number((performance.now() - begin).toFixed(2)) }, backup: { lastBackupAt: latest } } };
  }
  function prometheus() {
    const { size } = schemaSize(), lines = [];
    const metric = (name, help, type, values) => { lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`, ...values); };
    metric('ehr_up', 'The EHR API is running.', 'gauge', [`ehr_up{version="${version}",environment="${environment}"} 1`]);
    metric('ehr_uptime_seconds', 'Seconds since the API started.', 'gauge', [`ehr_uptime_seconds ${Math.round((Date.now() - started) / 1000)}`]);
    for (const [name, field] of [['calls','calls'], ['async_calls','asyncCalls'], ['database_ms','dbMs'], ['pool_ms','poolMs'],
      ['sql_ms','sqlMs'], ['lock_ms','lockMs'], ['chart_ms','chartMs'], ['serialize_ms','serializeMs'], ['bytes','bytes'],
      ['chart_hits','hits'], ['chart_misses','misses']]) {
      const metricName = 'ehr_request_' + name + '_total';
      metric(metricName, 'Accumulated request ' + name + ' by method and route.', 'counter',
        [...metrics.groups.values()].map(g => metricName + '{method="' + g.method + '",route="' + g.group + '"} ' + Math.round(g.cost?.[field] || 0)));
    }
    metric('ehr_http_requests_total', 'API requests by method, route group and status class.', 'counter', [...metrics.groups.values()].flatMap(group => Object.entries(group.statuses).map(([status, count]) => `ehr_http_requests_total{method="${group.method}",route="${group.group}",status="${status}"} ${count}`)));
    let cumulative = 0;
    metric('ehr_http_request_duration_ms', 'API request durations.', 'histogram', [...buckets.map((limit, index) => { cumulative += metrics.histogram[index]; return `ehr_http_request_duration_ms_bucket{le="${limit}"} ${cumulative}`; }), `ehr_http_request_duration_ms_bucket{le="+Inf"} ${metrics.count}`, `ehr_http_request_duration_ms_sum ${metrics.sum.toFixed(1)}`, `ehr_http_request_duration_ms_count ${metrics.count}`]);
    metric('ehr_database_size_bytes', 'Size of EHIS tables and indexes.', 'gauge', [`ehr_database_size_bytes{schema="${db.schema}"} ${size}`]);
    metric('ehr_active_sessions', 'Signed-in sessions that have not expired.', 'gauge', [`ehr_active_sessions ${db.prepare('SELECT count(*) AS n FROM sessions WHERE expires_at > ?').get(Date.now()).n}`]);
    metric('ehr_backups_total', 'Backups since the API started, by result.', 'counter', [`ehr_backups_total{result="ok"} ${metrics.backups.ok}`, `ehr_backups_total{result="failed"} ${metrics.backups.failed}`]);
    const latest = metrics.lastBackup?.createdAt || listBackups()[0]?.createdAt;
    metric('ehr_last_backup_timestamp_seconds', 'Time of the newest backup.', 'gauge', [`ehr_last_backup_timestamp_seconds ${latest ? Math.round(Date.parse(latest) / 1000) : 0}`]);
    metric('ehr_open_alerts', 'Alerts not yet acknowledged.', 'gauge', [`ehr_open_alerts ${alertList().filter(item => !item.acknowledged).length}`]);
    metric('ehr_open_hospital_incidents', 'Hospital exchange incidents awaiting resolution.', 'gauge', [`ehr_open_hospital_incidents ${openIncidents()}`]);
    return lines.join('\n') + '\n';
  }
  function sessions() {
    const names = new Map(people().map(person => [person.id, person.name]));
    return db.prepare('SELECT token_hash, user_id, expires_at FROM sessions WHERE expires_at > ? ORDER BY expires_at DESC').all(Date.now())
      .map(row => ({ id: row.token_hash.slice(0, 12), userId: row.user_id, name: names.get(row.user_id) || row.user_id, expiresAt: new Date(row.expires_at).toISOString() }));
  }
  function status(req, sessionHash, user) {
    const groups = [...metrics.groups.values()].map(group => ({ method: group.method, group: group.group, count: group.count, errors: group.statuses['5xx'] || 0, averageMs: Math.round(group.sum / group.count), p95Ms: Math.round(percentile(group.samples, 0.95)), maxMs: Math.round(group.max),
      perRequest: Object.fromEntries(Object.entries(group.cost || {}).map(([label, total]) => [label, +(total / group.count).toFixed(2)])) })).sort((a, b) => b.count - a.count);
    const own = sessionHash(req);
    const marks = readArchived.all(), visible = marks.length ? readablePatients(user, marks.map(row => row.patient_id)) : new Set();
    return { openIncidents: openIncidents(), privacyRequests: review.openRequests(user), retentionReview: review.due(user), health: health(), node: process.version, platform: `${os.type()} ${os.release()}`, memoryMb: Math.round(process.memoryUsage().rss / 1048576), requests: { total: metrics.count, groups }, sessions: sessions().map(item => ({ ...item, current: own?.startsWith(item.id) || false })), jobs: jobList(), alerts: alertList(), config: config(), environment, notice: config().notice, backups: listBackups(), archived: marks.filter(row => visible.has(row.patient_id)).map(row => ({ patientId: row.patient_id, encounterId: row.encounter_id, ...JSON.parse(row.data) })), database: databaseInfo(), performance: existsSync(loadReportFile) ? JSON.parse(readFileSync(loadReportFile, 'utf8')) : null };
  }
  function exportConfiguration() {
    const existing = new Set(db.tables());
    return { format: 'ehis-configuration', version, environment, exportedAt: new Date().toISOString(), tables: Object.fromEntries(configurationTables.filter(table => existing.has(table)).map(table => [table, db.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all().map(({ rowid, ...row }) => row)])) };
  }
  function validateConfiguration(name, rows) {
    const peopleIds = new Set(people().map(person => person.id));
    const validList = (values, valid) => Array.isArray(values) && values.every(valid) && new Set(values).size === values.length;
    const knownWard = id => departments.some(department => department.wards.some(ward => ward.id === id));
    const invalid = () => fail(400, 'The configuration file could not be read.');
    for (const row of rows) {
      const data = JSON.parse(row.data);
      if (!data || typeof data !== 'object' || Array.isArray(data)) invalid();
      const only = keys => { if (Object.keys(data).some(key => !keys.includes(key))) invalid(); };
      if (name === 'app_settings') {
        const { aiProvider, aiModel } = { ...defaultSettings, ...data };
        // An inactive assistant can retain its previous model for the next activation.
        const context = { environment, aiProvider: aiProvider === 'off' ? undefined : aiProvider, aiModel };
        for (const [key, value] of Object.entries(data)) if (!Object.hasOwn(settingDefinitions, key) || settingError(key, value, context)) invalid();
        if (settingError('aiModel', aiModel, context)) invalid();
      } else if (name === 'ops_config') {
        if (opsConfigError(data)) invalid();
      } else if (name === 'teams') {
        only(['id', 'name', 'memberIds', 'wardId']);
        if (data.id !== row.id || !/^TEAM-[\w-]+$/.test(row.id) || typeof data.name !== 'string' || !data.name.trim() || data.name.length > 80 ||
            !validList(data.memberIds, id => peopleIds.has(id)) || !data.memberIds.length || (data.wardId && !knownWard(data.wardId))) invalid();
      } else if (name === 'staff_access') {
        only(['roles', 'admin', 'headOf', 'wardId', 'grants', 'revokes', 'idleMinutes', 'disabled']);
        if (!peopleIds.has(row.user_id) || !validList(data.roles, id => roles().some(role => role.id === id)) || !data.roles.length ||
            typeof data.admin !== 'boolean' || (data.disabled !== undefined && typeof data.disabled !== 'boolean') ||
            (data.headOf !== null && !departments.some(item => item.id === data.headOf)) || (data.wardId !== undefined && !knownWard(data.wardId)) ||
            ![data.grants, data.revokes].every(list => validList(list, key => Object.hasOwn(permissionDefinitions, key))) ||
            (data.idleMinutes !== null && !integer(data.idleMinutes, 1, 720))) invalid();
      } else if (name === 'or_config') {
        only(['id', 'version', 'updatedBy', 'updatedAt', 'items']);
        if (!Object.hasOwn(catalogues, row.id) || row.id !== data.id || !Number.isSafeInteger(data.version) || data.version < 1) invalid();
        checkCatalogue(data.id, data.items);
      }
    }
  }
  function importConfiguration(body, user) {
    fields(body, ['format', 'version', 'environment', 'exportedAt', 'tables']);
    if (body.format !== 'ehis-configuration' || !body.tables || typeof body.tables !== 'object') fail(400, 'Choose a configuration file exported from this application.');
    const names = Object.keys(body.tables);
    if (!names.length || names.some(name => !configurationTables.includes(name))) fail(400, 'The configuration file contains an unknown table.');
    const before = exportConfiguration().tables;
    db.exec('BEGIN');
    try {
      for (const name of names) {
        const columns = db.columns(name).map(column => column.name).filter(key => key !== "rowid");
        let rows = body.tables[name];
        if (!Array.isArray(rows) || rows.length > 5000 || rows.some(row => !row || typeof row !== 'object' || Object.keys(row).sort().join() !== [...columns].sort().join())) fail(400, 'The configuration file could not be read.');
        // Settings retired since the export (the 12-hour day-time total became part of Nursing shifts) are dropped, not refused.
        if (name === 'app_settings') rows = rows.map(row => { const data = JSON.parse(row.data); if (data && typeof data === 'object') delete data.fluidBalanceDayShift; return { ...row, data: JSON.stringify(data) }; });
        validateConfiguration(name, rows);
        db.exec(`DELETE FROM "${name}"`);
        const insert = db.prepare(`INSERT INTO "${name}" (${columns.map(column => `"${column}"`).join(',')}) VALUES (${columns.map(() => '?').join(',')})`);
        for (const row of rows) insert.run(...columns.map(column => row[column]));
      }
      if (!people().some(person => person.admin && !person.disabled)) fail(409, 'At least one administrator is required.');
      if (names.includes('staff_access')) for (const person of people()) if (person.disabled) db.prepare('DELETE FROM sessions WHERE user_id=?').run(person.id);
      const describe = tables => Object.fromEntries(names.map(name => [name, { count: tables[name].length, digest: storage().sign(tables[name]) }]));
      audit(change('configuration.imported', 'system', 'configuration', 'admin', describe(before), describe(body.tables)), user);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); if (error.status) throw error; fail(400, 'The configuration file could not be read.'); }
    return { imported: names };
  }
  function docsList() { return documents.map(({ id, title, language }) => ({ id, title, language })); }
  function documentText(id) {
    const item = documents.find(entry => entry.id === id);
    if (!item) fail(404, 'The document was not found.');
    if (item.id === 'workflows') {
      const articles = readWorkflows();
      const keywords = Object.fromEntries(articles.map(article => [article.heading, article.keywords]));
      return { ...item, markdown: workflowManual(articles), keywords };
    }
    return { ...item, markdown: readFileSync(path.join(repository, item.file), 'utf8') };
  }

  // Returns true when the request was an operations route and has been answered.
  async function handle(req, res, route, url, user, sessionHash) {
    const method = req.method;
    if (method === 'GET' && route === '/health') { const result = health(); send(res, result.status === 'ok' ? 200 : 503, isAdmin(user) ? result : { status: result.status }); return true; }
    if (method === 'GET' && route === '/metrics') {
      const token = process.env.EHR_METRICS_TOKEN, given = (req.headers.authorization || '').replace(/^Bearer /, '');
      const tokenOk = token && given.length === token.length && timingSafeEqual(Buffer.from(given), Buffer.from(token));
      if (!tokenOk && !isAdmin(user)) fail(403, 'Only administrators and the monitoring token can read metrics.');
      res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8', 'Cache-Control': 'no-store' }).end(prometheus());
      return true;
    }
    if (method === 'GET' && route === '/ops/notice') { send(res, 200, { environment, notice: config().notice, exportTemplates: config().exportTemplates }); return true; }
    if (!route.startsWith('/ops/') && !route.startsWith('/reports/') && !['/search', '/privacy-reviews'].includes(route)) return false;
    if (!user) fail(401, 'Open the demo workspace to start a local session.');
    if (method === 'GET' && route === '/ops/downtime') {
      const language = url.searchParams.get('lang') || 'en';
      if (!['en', 'et'].includes(language)) fail(400, 'Choose English or Estonian.');
      const snapshot = clinicalWorkspace(user);
      for (const record of snapshot.records) if (!record.restricted) disclose(record.patient.id, user, 'downtime');
      audit(change('downtime.exported', 'downtime', 'snapshot', 'admin', null, { patientIds: snapshot.records.filter(record => !record.restricted).map(record => record.patient.id), cutoff: snapshot.now }), user);
      send(res, 200, { html: downtimeHtml(snapshot, user, language), cutoff: snapshot.now }); return true;
    }
    if (method === 'GET' && route === '/ops/docs') { send(res, 200, { documents: docsList() }); return true; }
    let match = route.match(/^\/ops\/docs\/([\w-]+)$/);
    if (method === 'GET' && match) { send(res, 200, documentText(match[1])); return true; }
    // Reports and cross-patient record search are management work, refused for roles whose menu has no Reports (SIM12 0N26).
    // Study candidate search belongs to the research workflow in the chart and keeps its own check.
    if ((route === '/search' || (route.startsWith('/reports/') && route !== '/reports/candidates')) && !showsReports(user)) fail(403, 'Reports are for department heads and administrators.');
    if (route === '/search' && !allows(user, 'searchRecords')) fail(403, 'Your role cannot search patient records.');
    if (method === 'GET' && route === '/search') { send(res, 200, reports.search(url.searchParams.get('q') || '', user, ids => searchScope(user, ids))); return true; }
    if (method === 'GET' && route === '/reports/saved') { send(res, 200, { reports: reports.savedReports(user) }); return true; }
    if (method === 'POST' && route === '/reports/saved') { send(res, 200, { reports: reports.save(await json(req), user) }); return true; }
    match = route.match(/^\/reports\/saved\/([\w-]+)\/delete$/);
    if (method === 'POST' && match) { fields(await json(req), []); send(res, 200, { reports: reports.remove(match[1], user) }); return true; }
    if (method === 'POST' && route === '/reports/run') { const body = await json(req); fields(body, ['spec']); send(res, 200, reports.run(body.spec, user)); return true; }
    if (method === 'POST' && route === '/reports/patients') { send(res, 200, reports.patients(await json(req), user, ids => searchScope(user, ids))); return true; }
    if (method === 'POST' && route === '/reports/candidates') { const body = await json(req); send(res, 200, reports.candidates(body, user, chartBatches(user))); return true; }
    if (method === 'POST' && route === '/reports/evaluation') { send(res, 200, reports.evaluate(await json(req), user)); return true; }
    // Portal privacy requests for administrators and the privacy officer (readLogs), who sees no charts.
    if (route === '/privacy-reviews' && ['GET', 'POST'].includes(method)) {
      if (!isAdmin(user) && !allows(user, 'readLogs')) fail(403, 'Only administrators can browse the audit log.');
      if (method === 'POST') review.resolve(await json(req), user);
      send(res, 200, { privacyRequests: review.openRequests(user) }); return true;
    }
    if (!route.startsWith('/ops/')) return false;
    if (!isAdmin(user)) fail(403, 'Only administrators can use the system tools.');
    if (method === 'GET' && route === '/ops/status') { send(res, 200, status(req, sessionHash, user)); return true; }
    if (method === 'GET' && route === '/ops/configuration') { send(res, 200, exportConfiguration()); return true; }
    if (!['POST', 'PUT'].includes(method)) return false;
    const body = await json(req);
    const done = (result, value = status(req, sessionHash, user)) => { send(res, 200, { ...value, result }); return true; };
    if (method === 'POST' && route === '/ops/privacy-requests') return done(review.resolve(body, user));
    if (method === 'POST' && route === '/ops/retention') return done(review.decide(body, user));
    if (method === 'PUT' && route === '/ops/config') {
      const error = opsConfigError(body);
      if (error) fail(400, error);
      const before = config();
      writeConfig.run(JSON.stringify(body));
      for (const job of Object.values(jobs)) job.nextRun = Date.now() + job.interval();
      audit(change('system.configured', 'system', 'operations', 'admin', before, body), user);
      return done('Settings saved.');
    }
    if (method === 'POST' && route === '/ops/configuration') return done(importConfiguration(body, user));
    if (method === 'POST' && route === '/ops/backups') { fields(body, []); const manifest = await createBackup('Manual', user); audit(change('system.backedUp', 'system', manifest.name, 'admin', null, { name: manifest.name, sizeBytes: manifest.sizeBytes }), user); return done(manifest); }
    match = route.match(/^\/ops\/backups\/([^/]+)\/(verify|restore)$/);
    if (method === 'POST' && match) {
      if (match[2] === 'verify') { fields(body, []); return done(verifyBackup(match[1])); }
      fields(body, ['confirm']);
      if (body.confirm !== match[1]) fail(400, 'Type the backup name to confirm the restore.');
      return done(await restoreBackup(match[1], user));
    }
    match = route.match(/^\/ops\/jobs\/(\w+)\/(run|pause|resume|cancel)$/);
    if (method === 'POST' && match) {
      fields(body, []);
      const job = Object.hasOwn(jobs, match[1]) && jobs[match[1]];
      if (!job) fail(404, 'The job was not found.');
      if (match[2] === 'run') { if (job.running) fail(409, 'This job is already running.'); return done(await runJob(job)); }
      if (match[2] === 'cancel') { if (!job.running || job.id !== 'backup') fail(409, 'Only a running backup can be cancelled.'); job.cancel = true; return done('Cancelling.'); }
      job.paused = match[2] === 'pause';
      return done(job.paused ? 'Paused.' : 'Resumed.');
    }
    match = route.match(/^\/ops\/sessions\/([a-f0-9]{12})\/end$/);
    if (method === 'POST' && match) {
      fields(body, []);
      if (sessionHash(req)?.startsWith(match[1])) fail(409, 'You cannot end your own session here. Sign out instead.');
      const ended = db.prepare("DELETE FROM sessions WHERE substr(token_hash,1,12) = ?").run(match[1]).changes;
      if (!ended) fail(404, 'The session was not found.');
      audit(change('system.sessionEnded', 'system', match[1], 'admin', null, { session: match[1] }), user);
      return done('Session ended.');
    }
    match = route.match(/^\/ops\/database\/(check|vacuum|checkpoint)$/);
    if (method === 'POST' && match) {
      fields(body, []);
      if (match[1] === 'check') {
        const invalid = db.prepare('SELECT count(*) AS n FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE c.relnamespace=current_schema()::regnamespace AND NOT i.indisvalid').get().n;
        if (invalid) raise('databaseCheck', { invalid });
        return done(invalid ? 'Invalid indexes' : 'ok');
      }
      if (match[1] === 'vacuum') {
        db.exec('VACUUM (ANALYZE) ' + db.tables().map(identifier).join(', '));
        return done('Database vacuumed.');
      }
      checkpoint();
      return done('Log checkpoint complete.');
    }
    match = route.match(/^\/ops\/alerts\/(\d+)\/acknowledge$/);
    if (method === 'POST' && match) {
      fields(body, []);
      const row = db.prepare('SELECT data FROM ops_alerts WHERE id=?').get(Number(match[1]));
      if (!row) fail(404, 'The alert was not found.');
      db.prepare('UPDATE ops_alerts SET data=? WHERE id=?').run(JSON.stringify({ ...JSON.parse(row.data), acknowledged: true, acknowledgedBy: user.name }), Number(match[1]));
      return done('Alert acknowledged.');
    }
    fail(404, 'The requested demo API endpoint was not found.');
  }

  return { migrateLegacy: legacy.migrate, backupDirectory, privateFolders: [backupDirectory, archiveDirectory].filter(Boolean), observe, handle, applyTo, createBackup, restoreBackup, verifyBackup, maintenance, archive, listBackups, health, prometheus, reports, environment, untilNightly, runJob: id => runJob(jobs[id]), close: () => clearInterval(timer) };
}
