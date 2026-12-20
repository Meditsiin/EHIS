// r2 Operations in the browser: the System view (administrators), the Help view with searchable documentation,
// the environment and maintenance banner, live character counters, case export and the archived-encounter badge.
import { foldSearch } from './search.js';
import { t, getLanguage, recordText } from './i18n.js';
import { installReports, renderReports } from './reports.js';
import { showsReports } from './navigation.js';
import { footer, richText, h, errorBox, viewTabs, actionMenu } from './views.js';
import { plainText } from './rich-text.js';
import { privacyRequestTypes } from './interop.js';
import { renderExchange, incidentDialog } from './hospital-incidents.js';
import { timingResult } from './load-report.js';
import { allows } from './permissions.js';
import { staffPicker, staffPickerValues } from './staff-search.js';
import { canTeamwork } from './teamwork.js';

let app;
const opsModules = ['reports', 'help', 'system'];
export const isOpsModule = module => opsModules.includes(module);
const system = { tab: 'status', data: null, loading: false, error: null, result: null };
const help = { documents: null, texts: {}, selected: null, query: '', error: null };
let publicState = { environment: 'production', notice: '', exportTemplates: [] };
const bytes = value => value >= 1048576 ? `${(value / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(value / 1024))} kB`;
const when = value => value ? app.stamp(value) : '—';
const field = (id, label, value, attributes = '') => `<label class="field">${h(t(label))}<input id="${id}" value="${h(value)}" ${attributes}/></label>`;

export function installOps(context) {
  app = context;
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./ops.css', import.meta.url).href }));
  installReports({ ...context, download });
  const click = event => {
    const incident = event.target.closest('[data-incident-action]');
    if (incident && system.exchange) return incidentDialog({ ...app, refresh: loadStatus }, system.exchange, incident.dataset);
    const target = event.target.closest('[data-ops-module], [data-ops-tab], [data-ops-action], [data-ops-doc], [data-ops-hit], [data-ops-export], [data-ops-downtime]');
    if (!target) return;
    const { dataset } = target;
    if (dataset.opsModule) return openModule(dataset.opsModule);
    if (dataset.opsTab) {
      system.tab = dataset.opsTab; system.result = null;
      if (system.tab === 'exchange') loadStatus();
      return app.render();
    }
    if (dataset.opsDoc) { help.selected = dataset.opsDoc; help.query = ''; return loadDocument(dataset.opsDoc); }
    if (dataset.opsHit) { const [id, anchor] = dataset.opsHit.split('#'); help.selected = id; help.query = ''; return loadDocument(id, anchor); }
    if (dataset.opsExport !== undefined) return exportDialog();
    if (target.hasAttribute('data-ops-downtime')) return app.api(`ops/downtime?lang=${getLanguage()}`).then(data => download(`downtime-${app.demoDate()}.html`, data.html, 'text/html')).catch(error => app.feedback(error.message, true));
    action(dataset.opsAction, target);
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.root.addEventListener('input', event => {
    if (event.target.id !== 'ops-help-search') return;
    help.query = event.target.value;
    app.render();
    const input = app.root.querySelector('#ops-help-search');
    input.focus(); input.setSelectionRange(input.value.length, input.value.length);
  });
  app.root.addEventListener('submit', event => { if (event.target.id === 'ops-config-form') { event.preventDefault(); saveConfig(event.target); } });
  app.dialog.addEventListener('submit', event => {
    if (event.target.id === 'ops-review-form') { event.preventDefault(); submitReview(event.target); }
    if (event.target.id === 'ops-restore-form') { event.preventDefault(); restore(event.target); }
    if (event.target.id === 'ops-export-form') { event.preventDefault(); runExport(event.target); }
  });
  app.dialog.addEventListener('change', event => { if (event.target.id === 'ops-export-template') applyTemplate(event.target.value); });
  installCounters();
  installBanner();
}

// --- Navigation ---
export function opsNavigation() {
  const user = app.state.currentUser;
  if (!user) return '';
  const links = [...(showsReports(user) ? [['reports', 'Reports', 'Reports and statistics', 'chart']] : []), ['help', 'Help', 'Help and guides', 'help'], ...(user.admin ? [['system', 'System', 'System status and maintenance', 'server']] : [])];
  return `<nav class="workarea-nav ops-nav" aria-label="${h(t('Reports and help'))}">${links.map(([id, label, description, icon]) => `<button data-ops-module="${id}" title="${h(t(description))}" aria-label="${h(t(label))}" ${app.state.module === id ? 'aria-current="page"' : ''}>${app.icon(icon)}<span class="sidebar-text">${h(t(label))}</span></button>`).join('')}</nav>`;
}
function openModule(id) {
  app.state.module = id; app.state.feedback = null; app.state.sidebarOpen = false;
  document.body.classList.remove('navigation-open');
  if (id === 'system') loadStatus();
  if (id === 'help') loadHelp();
  app.render();
}
export function renderOps() {
  if (app.state.module === 'reports') return renderReports();
  if (app.state.module === 'help') return renderHelp();
  return renderSystem();
}

// --- System view ---
let statusRequest = 0;
async function loadStatus() {
  const request = ++statusRequest;
  const exchange = system.tab === 'exchange';
  system.exchange = null;
  system.loading = true;
  try {
    const [data, monitor] = await Promise.all([app.api('ops/status'), exchange ? app.api('admin/hospital-incidents') : null]);
    if (request !== statusRequest) return;
    system.data = data; system.exchange = monitor; system.error = null;
  } catch (error) {
    if (request !== statusRequest) return;
    system.error = error.message;
  }
  system.loading = false;
  if (app.state.module === 'system') app.render();
}
async function call(path, body = {}, method = 'POST', message = null) {
  system.loading = true; system.error = null; app.render();
  try {
    const data = await app.api(path, body, method);
    system.data = data; system.result = data.result;
    if (message) app.feedback(message);
    publicState = { ...publicState, notice: data.notice, exportTemplates: data.config.exportTemplates };
    renderBanner();
  } catch (error) { system.error = error.message; }
  system.loading = false; app.render();
}
function action(name, target) {
  const { id } = target.dataset;
  if (Object.hasOwn(reviewActions, name)) return reviewDialog(name, id);
  if (name === 'refresh') { loadStatus(); return; }
  if (name === 'backup') return call('ops/backups', {}, 'POST', 'Backup created.');
  if (name === 'verify') return call(`ops/backups/${encodeURIComponent(id)}/verify`);
  if (name === 'restore') return restoreDialog(id);
  if (name === 'check' || name === 'vacuum' || name === 'checkpoint') return call(`ops/database/${name}`);
  if (name === 'end-session') return call(`ops/sessions/${id}/end`, {}, 'POST', 'Session ended.');
  if (name === 'acknowledge') return call(`ops/alerts/${id}/acknowledge`);
  if (['run', 'pause', 'resume', 'cancel'].includes(name)) return call(`ops/jobs/${id}/${name}`);
  if (name === 'add-rule' || name === 'remove-rule') {
    const retention = [...app.root.querySelectorAll('[id^="ops-ret-"]')].map(input => [input.id, input.value]);
    system.data.config.archiveRules = name === 'add-rule' ? [...readRules(), { id: `rule-${Date.now().toString(36)}`, icd10Prefix: '', monthsAfterClosure: 12 }].slice(0, 20) : readRules().filter(rule => rule.id !== id);
    app.render();
    for (const [id, value] of retention) app.root.querySelector('#' + id).value = value;
    return;
  }
  if (name === 'export-config') return downloadConfiguration();
  if (name === 'import-config') return app.root.querySelector('#ops-config-file')?.click();
  if (name === 'print-doc') {
    const closed = app.root.querySelectorAll('.ops-doc details:not([open])');
    for (const section of closed) section.open = true;
    try { window.print(); }
    finally { for (const section of closed) section.open = false; }
    return;
  }
}
function readRules() {
  return [...app.root.querySelectorAll('[data-rule-row]')].map(row => ({ id: row.dataset.ruleRow, icd10Prefix: row.querySelector('[name="rule-prefix"]').value.trim().toUpperCase(), monthsAfterClosure: Number(row.querySelector('[name="rule-months"]').value) }));
}
const readRetention = () => Object.fromEntries([['clinicalYears', 'clinical'], ['accessLogYears', 'access'], ['sessionDays', 'sessions'], ['alertDays', 'alerts']].map(([key, id]) => [key, Number(app.root.querySelector('#ops-ret-' + id).value)]));
// Each tab's form changes part of the configuration; the rest is sent unchanged.
function saveConfig(form) {
  const config = structuredClone(system.data.config), value = id => form.querySelector('#' + id)?.value;
  const number = id => Number(value(id));
  if (form.dataset.part === 'backup') Object.assign(config, { backupIntervalHours: number('ops-backup-hours'), backupKeepDays: number('ops-backup-days') });
  if (form.dataset.part === 'retention') { config.retention = readRetention(); config.archiveRules = readRules(); }
  if (form.dataset.part === 'alerts') { config.alerts = { errorThreshold: number('ops-alert-errors'), slowRequestMs: number('ops-alert-slow'), webhookUrl: value('ops-alert-webhook').trim(), email: value('ops-alert-email').trim() }; config.notice = value('ops-notice').trim(); }
  call('ops/config', config, 'PUT', 'Settings saved.');
}
function restoreDialog(name) {
  const backup = system.data?.backups.find(item => item.name === name);
  if (!backup) return;
  app.openDialog('Restore from backup', `<form id="ops-restore-form" class="note-form" data-name="${h(name)}"><p class="small">${h(t('All patient data returns to the state of {time}. Changes made after it are replaced; a safety backup of the current state is made first. Sign-ins and monitoring alerts are kept.', { time: when(backup.createdAt) }))}</p>
    <label class="field">${h(t('Type the backup name to confirm'))}<input id="ops-restore-confirm" autocomplete="off" spellcheck="false" placeholder="${h(name)}"/></label>${errorBox('ops-restore-error')}</form>`,
  footer('ops-restore-form', 'Restore'), 'System');
}
async function restore(form) {
  const name = form.dataset.name, notice = form.querySelector('#ops-restore-error');
  try {
    const data = await app.api(`ops/backups/${encodeURIComponent(name)}/restore`, { confirm: form.querySelector('#ops-restore-confirm').value.trim() });
    system.data = data; system.result = data.result;
    app.closeDialog();
    app.applyWorkspace(await app.api('workspace'));
    app.feedback('The database was restored from the backup.');
    app.render();
  } catch (error) { notice.textContent = t(error.message); notice.hidden = false; }
}
async function downloadConfiguration() {
  try {
    const data = await app.api('ops/configuration');
    download(`ehis-configuration-${data.environment}.json`, JSON.stringify(data, null, 2), 'application/json');
  } catch (error) { system.error = error.message; app.render(); }
}
function download(name, content, type) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([content], { type })), download: name });
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
async function importConfiguration(file) {
  let body;
  try { body = JSON.parse(await file.text()); } catch { system.error = 'Choose a configuration file exported from this application.'; app.render(); return; }
  await call('ops/configuration', body, 'POST', 'Configuration imported.');
  app.applyWorkspace(await app.api('workspace'));
  app.render();
}

const alertText = alert => t({
  hospitalIsolation: 'Exchange suspended with {name}. Review the open incident under Hospital exchange.',
  errors: '{count} server errors in {minutes} minutes', slow: 'Slow request: {route} took {ms} ms', backupFailed: 'Backup failed: {error}',
  backupOverdue: 'No backup for {hours} hours', databaseCheck: 'Database check failed: {result}', restored: 'Database restored from {name} (safety backup {safety})',
}[alert.kind] || alert.kind, alert.params);
const docIcons = { manual: 'help', workflows: 'clipboard', technical: 'settings', features: 'star', database: 'server', changelog: 'clock' };
const tabs = [['status', 'Status', 'monitor'], ['exchange', 'Hospital exchange', 'send'], ['database', 'Database', 'server'], ['backups', 'Backups', 'refresh'], ['retention', 'Archiving and retention', 'clock'], ['alerts', 'Alerts', 'warning'], ['performance', 'Performance', 'chart']];
function renderSystem() {
  if (!app.state.currentUser?.admin) return app.heading('System', '') + `<p class="empty">${h(t('Only administrators can use the system tools.'))}</p>`;
  const sections = viewTabs('ops-tab', tabs, system.tab, 'System');
  const controls = `<button class="secondary-button" data-ops-action="refresh">${h(t('Refresh'))}</button>`;
  const error = system.error ? `<p class="dialog-error" role="alert">${h(t(system.error))}</p>` : '';
  const result = system.result && typeof system.result === 'string' ? `<p class="ops-result" role="status">${h(t(system.result))}</p>` : '';
  if (!system.data) return app.heading('System', '', controls, sections) + error + `<p class="empty">${h(t(system.loading ? 'Loading…' : 'No data.'))}</p>`;
  const body = system.tab === 'exchange'
    ? (system.error && !system.exchange ? '' : renderExchange(system.exchange, app.state.environment === 'demo', { table, tiles, panel }))
    : { status: statusTab, database: databaseTab, backups: backupsTab, retention: retentionTab, alerts: alertsTab, performance: performanceTab }[system.tab]();
  const locked = app.state.environment === 'demo' ? `<p class="feedback">${h(t('Demo environment: organisation settings, staff access and system tools are read only.'))}</p>` : '';
  return app.heading('System', '', controls, sections) + locked + error + result + body;
}
const panel = (title, body, description = '') => `<section class="panel"><div class="panel-header"><div><h2>${h(t(title))}</h2>${description ? `<p>${h(t(description))}</p>` : ''}</div></div>${body}</section>`;
const tiles = items => `<div class="ops-tiles">${items.map(([label, value, tone = '']) => `<div class="ops-tile ${tone}"><span>${h(t(label))}</span><strong>${h(value)}</strong></div>`).join('')}</div>`;
const table = (headings, rows, empty) => rows.length ? `<div class="table-scroll"><table><thead><tr>${headings.map(item => `<th>${h(t(item))}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : `<p class="empty">${h(t(empty))}</p>`;
const button = (name, label, id = '', disabled = false, kind = 'text-button') => `<button class="${kind}" data-ops-action="${name}" ${id ? `data-id="${h(id)}"` : ''} ${disabled || system.loading ? 'disabled' : ''}>${h(t(label))}</button>`;
const environmentLabel = value => t({ development: 'Development environment', test: 'Test environment', preproduction: 'Pre-production environment', demo: 'Demo environment', production: 'Production environment' }[value] || value);
function statusTab() {
  const data = system.data, open = data.alerts.filter(item => !item.acknowledged).length;
  const size = data.database.files.reduce((sum, file) => sum + file.sizeBytes, 0);
  const summary = tiles([
    ['Status', t(data.health.status === 'ok' ? 'Running' : 'Failing'), data.health.status === 'ok' ? 'good' : 'bad'], ['Environment', environmentLabel(data.environment)],
    ['Version', data.health.version], ['Uptime', t('{minutes} min', { minutes: Math.round(data.health.uptimeSeconds / 60) })],
    ['Open incidents', data.openIncidents, data.openIncidents ? 'bad' : 'good'],
    ['Database response', `${data.health.checks.database.latencyMs} ms`], ['Database size', bytes(size)], ['Memory', `${data.memoryMb} MB`],
    ['Requests', String(data.requests.total)], ['Open alerts', String(open), open ? 'bad' : 'good'], ['Last backup', data.backups[0] ? when(data.backups[0].createdAt) : t('None')],
  ]);
  const requests = table(['Request', 'Count', 'Server errors', 'Average', 'p95', 'Slowest'], data.requests.groups.map(item => `<tr><td><code translate="no">${h(item.method)} /${h(item.group)}</code></td><td>${item.count}</td><td>${item.errors}</td><td>${item.averageMs} ms</td><td>${item.p95Ms} ms</td><td>${item.maxMs} ms</td></tr>`), 'No requests yet.');
  const sessions = table(['Staff member', 'Session', 'Expires', ''], data.sessions.map(item => `<tr><td>${h(item.name)}</td><td><code translate="no">${h(item.id)}</code>${item.current ? ` · ${h(t('This session'))}` : ''}</td><td>${when(item.expiresAt)}</td><td>${item.current ? '' : button('end-session', 'End session', item.id)}</td></tr>`), 'No active sessions.');
  const jobs = table(['Process', 'State', 'Last run', 'Result', 'Next run', ''], data.jobs.map(job => `<tr><td>${h(t(job.label))}</td><td>${h(t(job.running ? 'Running' : job.paused ? 'Paused' : 'Waiting'))}</td><td>${when(job.lastRun)}</td><td>${h(job.lastError ? t(job.lastError) : resultText(job.lastResult))}</td><td>${job.paused || !job.nextRun ? '—' : when(job.nextRun)}</td><td class="row wrap">${job.running ? (job.id === 'backup' ? button('cancel', 'Cancel', job.id) : '') : button('run', 'Run now', job.id)}${button(job.paused ? 'resume' : 'pause', job.paused ? 'Resume' : 'Pause', job.id)}</td></tr>`), 'No processes.');
  return panel('Health', summary + `<p class="small muted ops-endpoints">${h(t('Monitoring tools read {health} (health check) and {metrics} (Prometheus metrics).', { health: '/api/ehr/health', metrics: '/api/ehr/metrics' }))}</p>`)
    + panel('Requests since start', requests, 'Response times measured by the server for each kind of request.')
    + panel('Background processes', jobs, 'Scheduled jobs of this server. Pausing stops a job until it is resumed.')
    + panel('Signed-in sessions', sessions, 'Ending a session signs that person out on their next request.');
}
function resultText(result) {
  if (result == null) return '—';
  if (typeof result === 'string') return t(result);
  if (result.name) return result.name;
  if ('archived' in result) return t('{archived} archived, {sessions} sign-ins, {accessLog} access log entries, {alerts} alerts and {backups} backups removed', result);
  return JSON.stringify(result);
}
function databaseTab() {
  const db = system.data.database;
  const info = tiles([['PostgreSQL', db.version], ['Database size', bytes(db.files[0].sizeBytes)]]);
  const actions = `<div class="panel-body row wrap">${button('check', 'Check indexes', '', false, 'secondary-button')}${button('checkpoint', 'Checkpoint logs', '', false, 'secondary-button')}${button('vacuum', 'Vacuum database', '', false, 'secondary-button')}</div>`;
  const tablesList = table(['Table', 'Rows'], db.tables.map(item => `<tr><td><code translate="no">${h(item.name)}</code></td><td>${item.rows}</td></tr>`), 'No tables.');
  const configuration = `<div class="panel-body row wrap">${button('export-config', 'Export configuration', '', false, 'secondary-button')}${button('import-config', 'Import configuration', '', false, 'secondary-button')}<input type="file" id="ops-config-file" accept="application/json" hidden/></div>`;
  queueMicrotask(() => app.root.querySelector('#ops-config-file')?.addEventListener('change', event => { const [file] = event.target.files; if (file) importConfiguration(file); }, { once: true }));
  return panel('Database', info + actions) + panel('Tables', tablesList) + panel('Configuration', configuration, 'Organisation settings, theatre catalogues, staff access, care teams and these system settings, without patient data. Use it to give a test environment the same settings as production.');
}
function backupsTab() {
  const data = system.data, running = data.jobs.find(job => job.id === 'backup')?.running;
  const rows = data.backups.map(item => `<tr><td><code translate="no">${h(item.name)}</code></td><td>${when(item.createdAt)}</td><td>${h(t(item.reason.startsWith('Before restoring') ? 'Before a restore' : item.reason))}</td><td>${h(item.createdBy === 'System' ? t('System') : item.createdBy)}</td><td>${bytes(item.sizeBytes)}</td><td class="row wrap">${button('verify', 'Verify', item.name)}${button('restore', 'Restore', item.name)}</td></tr>`);
  const verify = system.result?.checks ? `<p class="ops-result" role="status">${h(t(system.result.ok ? 'Backup {name} verified: checksum, integrity and row counts match.' : 'Backup {name} failed verification.', { name: system.result.name }))}</p>` : '';
  const config = data.config;
  const form = `<form id="ops-config-form" data-part="backup" class="panel-body row wrap align-end">${field('ops-backup-hours', 'Back up every (hours, 0 = off)', config.backupIntervalHours, 'type="number" min="0" max="168" step="1" required')}${field('ops-backup-days', 'Keep backups (days)', config.backupKeepDays, 'type="number" min="1" max="3650" step="1" required')}<button class="primary-button" type="submit" ${system.loading ? 'disabled' : ''}>${h(t('Save'))}</button></form>`;
  return panel('Backups', `<div class="panel-body row wrap">${button('backup', running ? 'Backup running…' : 'Create backup now', '', running, 'primary-button')}<span class="small muted">${h(t('Folder: {folder}', { folder: data.database.backupDirectory || '—' }))}</span></div>${verify}${table(['Backup', 'Created', 'Reason', 'By', 'Size', ''], rows, 'No backups yet.')}`, 'Online copies made while the system is in use. Each is checked for integrity and described by a checksum and row counts.')
    + panel('Schedule', form, 'An hourly backup keeps at most one hour of data at risk. The newest backup is never removed.');
}
const reviewActions = { hold: 'Place hold', release: 'Release hold', erase: 'Erase encounter', completed: 'Mark completed', declined: 'Decline request' };
// The privacy officer (readLogs, no system tools) reviews portal privacy requests above the audit log: patient id and type only.
let privacyQueue = null;
const requestText = item => h(t(privacyRequestTypes[item.kind])) + (item.details ? `<div class="small muted">${h(item.details)}</div>` : '');
export function privacyReviewPanel() {
  const user = app.state.currentUser;
  if (user?.admin || !allows(user, 'readLogs')) return '';
  if (!privacyQueue) {
    privacyQueue = { privacyRequests: [], loading: true };
    app.api('privacy-reviews').then(data => { privacyQueue = data; app.render(); }).catch(error => { privacyQueue = { privacyRequests: [] }; app.feedback(error.message, true); });
  }
  const rows = privacyQueue.privacyRequests.map((item, index) => `<tr><td>${h(item.patientId)}</td><td>${requestText(item)}</td><td>${when(item.requested)}</td>
    <td class="row wrap"><button class="text-button" data-action="audit-patient-access" data-audit-patient="${h(item.patientId)}">${h(t('Chart access'))}</button>${button('completed', reviewActions.completed, String(index))}${button('declined', reviewActions.declined, String(index))}</td></tr>`);
  return panel('Privacy requests', privacyQueue.loading ? `<p class="empty">${h(t('Loading…'))}</p>` : table(['Patient', 'Request type', 'Time', ''], rows, 'No open requests.'), 'Record the decision after handling the request. This does not change or transmit a chart.');
}
function reviewDialog(action, index) {
  const privacy = ['completed', 'declined'].includes(action);
  const row = (privacy ? (app.state.currentUser?.admin ? system.data : privacyQueue).privacyRequests : system.data.retentionReview)[index];
  if (!row) return;
  const target = row.patientId + '/' + row.encounterId;
  const prompt = action === 'erase' ? `<p>${h(t('This permanently removes the encounter, its directly linked clinical rows and its archive. Sealed logs and historical backups remain.'))}</p>
    <label class="field">${h(t('Type {target} to confirm', { target }))}<input name="confirm" required autocomplete="off"/></label>` : '';
  const what = privacy ? t(privacyRequestTypes[row.kind]) : row.encounterId;
  app.openDialog(reviewActions[action], `<form id="ops-review-form" class="note-form"><p>${h(row.patientId)} · ${h(what)}</p>${privacy && row.details ? `<p class="small muted">${h(row.details)}</p>` : ''}
    <label class="field">${h(t('Review reference'))}<input name="reference" maxlength="80" required autocomplete="off"/></label>
    ${privacy ? `<label class="field">${h(t('Summary for the patient (optional)'))}<textarea name="outcome" rows="3" maxlength="500" placeholder="${h(t('Shown to the patient in the portal. The reference stays internal.'))}"></textarea></label>
      ${staffPicker('ops-review-notify', 'Notify a colleague (optional)', app.state.demoUsers.filter(person => canTeamwork(person) && person.id !== app.state.currentUser?.id), '')}` : ''}
    ${prompt}<div class="dialog-error" role="alert" hidden></div></form>`, footer('ops-review-form', reviewActions[action]), 'System');
  app.dialog.querySelector('#ops-review-form').review = { action, row, privacy };
}
async function submitReview(form) {
  const { action, row, privacy } = form.review;
  const reference = form.elements.reference.value.trim();
  const body = privacy ? { id: row.id, decision: action, reference, outcome: form.elements.outcome.value.trim(), notifyId: staffPickerValues(form, 'ops-review-notify')[0] || '' }
    : { action, reference, patientId: row.patientId, encounterId: row.encounterId, ended: row.ended, confirm: form.elements.confirm?.value };
  try {
    if (privacy && !app.state.currentUser?.admin) privacyQueue = await app.api('privacy-reviews', body);
    else {
      system.data = await app.api(privacy ? 'ops/privacy-requests' : 'ops/retention', body);
      system.result = null;
    }
    app.closeDialog(true);
    if (action === 'erase') app.applyWorkspace(await app.api('workspace'));
    app.render();
    app.feedback(system.data?.result?.pendingFiles ? 'Archive removal pending. Maintenance will retry.' : 'Review recorded.');
  } catch (error) {
    const box = form.querySelector('[role="alert"]');
    box.textContent = t(error.message);
    box.hidden = false;
  }
}
function retentionTab() {
  const { config, archived } = system.data, retention = config.retention;
  const rules = config.archiveRules.map(rule => `<div class="row wrap" data-rule-row="${h(rule.id)}">${`<label class="field">${h(t('ICD-10 code starts with'))}<input name="rule-prefix" value="${h(rule.icd10Prefix)}" maxlength="6" placeholder="${h(t('Any code'))}"/></label>`}<label class="field">${h(t('Months after the case closed'))}<input name="rule-months" type="number" min="0" max="1200" step="1" value="${h(rule.monthsAfterClosure)}" required/></label><button type="button" class="text-button" data-ops-action="remove-rule" data-id="${h(rule.id)}">${h(t('Remove'))}</button></div>`).join('');
  const form = `<form id="ops-config-form" data-part="retention" class="panel-body stack"><div class="row wrap">${field('ops-ret-clinical', 'Clinical records (years, at least 30)', retention.clinicalYears, 'type="number" min="30" max="100" step="1" required')}${field('ops-ret-access', 'Chart access log (years)', retention.accessLogYears, 'type="number" min="1" max="100" step="1" required')}${field('ops-ret-sessions', 'Expired sign-ins (days)', retention.sessionDays, 'type="number" min="1" max="365" step="1" required')}${field('ops-ret-alerts', 'Monitoring alerts (days)', retention.alertDays, 'type="number" min="1" max="3650" step="1" required')}</div>
    <fieldset class="ops-rules"><legend>${h(t('Archiving rules'))}</legend>${rules || `<p class="small muted">${h(t('No archiving rules. Closed cases stay in the active database.'))}</p>`}<button type="button" class="text-button" data-ops-action="add-rule">${app.icon('plus')}${h(t('Add rule'))}</button></fieldset>
    <div><button class="primary-button" type="submit" ${system.loading ? 'disabled' : ''}>${h(t('Save'))}</button></div></form>`;
  const list = table(['Patient', 'Encounter', 'Archived', 'Rule'], archived.map(item => `<tr><td>${h(app.patientName(item.patientId))}</td><td translate="no">${h(item.encounterId)}</td><td>${when(item.archivedAt)}</td><td>${h(item.icd10Prefix || t('Any code'))} · ${h(t('{months} months', { months: item.monthsAfterClosure }))}</td></tr>`), 'No archived encounters.');
  const reviews = (system.data.retentionReview || []).map((item, index) => `<tr><td>${h(item.patientId)}</td><td>${h(item.encounterId)}</td><td>${when(item.ended)}</td>
    <td>${item.state === 'hold' ? button('release', reviewActions.release, String(index)) : button('hold', reviewActions.hold, String(index)) + button('erase', reviewActions.erase, String(index))}</td></tr>`);
  const requests = (system.data.privacyRequests || []).map((item, index) => `<tr><td>${h(item.patientId)}</td><td>${requestText(item)}</td><td>${when(item.requested)}</td>
    <td>${button('completed', reviewActions.completed, String(index))}${button('declined', reviewActions.declined, String(index))}</td></tr>`);
  return panel('Retention periods', form, 'Maintenance flags eligible cases for review. Only an explicit decision can erase an encounter.')
    + panel('Privacy requests', table(['Patient', 'Request type', 'Time', ''], requests, 'No open requests.'), 'Record the decision after handling the request. This does not change or transmit a chart.')
    + panel('Clinical retention review', table(['Patient', 'Encounter', 'End', ''], reviews, 'No encounters due for review.'), 'An active hold prevents erasure and database restore.')
    + panel('Archived encounters', `<div class="panel-body">${button('run', 'Run archiving now', 'maintenance', false, 'secondary-button')}</div>${list}`);
}
function alertsTab() {
  const { config, alerts } = system.data;
  const list = table(['Time', 'Severity', 'Alert', 'Sent to', ''], alerts.map(item => `<tr class="${item.acknowledged ? 'muted' : ''}"><td>${when(item.at)}</td><td>${h(t({ info: 'Information', warning: 'Warning', critical: 'Critical' }[item.severity] || item.severity))}</td><td>${h(alertText(item))}</td><td>${item.channels.map(channel => h(channel.replace(/^In-app$/, t('In-app')).replace(/^Webhook /, t('Webhook (demo, not sent)') + ' ').replace(/^E-mail /, t('E-mail (demo, not sent)') + ' '))).join('<br>')}</td><td>${item.acknowledged ? h(t('Acknowledged')) : button('acknowledge', 'Acknowledge', String(item.id))}</td></tr>`), 'No alerts.');
  const form = `<form id="ops-config-form" data-part="alerts" class="panel-body stack"><div class="row wrap">${field('ops-alert-errors', 'Server errors in five minutes', config.alerts.errorThreshold, 'type="number" min="1" max="1000" step="1" required')}${field('ops-alert-slow', 'Slow request (ms)', config.alerts.slowRequestMs, 'type="number" min="100" max="60000" step="1" required')}${field('ops-alert-webhook', 'Webhook address', config.alerts.webhookUrl, 'type="url" maxlength="210"')}${field('ops-alert-email', 'E-mail address', config.alerts.email, 'type="email" maxlength="200"')}</div>
    ${field('ops-notice', 'Maintenance notice shown to every user', config.notice, 'maxlength="300"')}<div><button class="primary-button" type="submit" ${system.loading ? 'disabled' : ''}>${h(t('Save'))}</button></div></form>`;
  return panel('Alerts', list, 'Raised automatically on server errors, slow requests, failed or overdue backups and failed database checks.')
    + panel('Alert rules and channels', form, 'Webhook and e-mail delivery are demo channels: the alert records where it would be sent, nothing leaves this computer.');
}
function performanceTab() {
  const report = system.data.performance;
  if (!report) return panel('Performance', `<p class="empty">${h(t('No load test has been run yet. Run npm run ops:load to measure response times on generated data.'))}</p>`);
  const rows = report.results.map(item => {
    const result = timingResult(item), measured = result !== 'Not measured';
    const outcome = measured ? (item.pass ? 'ops-pass' : 'ops-fail') : '';
    return `<tr><td>${h(item.id)}</td><td>${h(t(item.label))}</td><td>${item.targetMs >= 1000 ? `${item.targetMs / 1000} s` : `${item.targetMs} ms`}</td><td>${measured ? item.medianMs + ' ms' : '—'}</td><td>${measured ? item.p95Ms + ' ms' : '—'}</td><td class="${outcome}">${h(t(result))}</td></tr>`;
  });
  return panel('Performance', `<p class="panel-body small">${h(t('Measured {time} with {patients} generated patients and {users} simultaneous users.', { time: when(report.finishedAt), patients: report.patients, users: report.users }))}</p>${table(['Requirement', 'Action', 'Target', 'Median', 'p95', 'Result'], rows, 'No results.')}`, 'Results of the load and response-time script (scripts/ehr-load.mjs).');
}

// --- Help: documentation with search ---
async function loadHelp() {
  try {
    if (!help.documents) help.documents = (await app.api('ops/docs')).documents;
    help.selected ||= getLanguage() === 'et' ? 'manual' : 'features';
    await Promise.all(help.documents.map(async item => {
      if (help.texts[item.id]) return;
      const { markdown, keywords } = await app.api('ops/docs/' + item.id);
      help.texts[item.id] = markdown;
      item.keywords = keywords;
    }));
    help.error = null;
  } catch (error) { help.error = error.message; }
  if (app.state.module === 'help') app.render();
}
async function loadDocument(id, anchor = null) {
  await loadHelp();
  app.render();
  const target = anchor ? app.root.querySelector(`#${CSS.escape(anchor)}`) : app.root.querySelector('.ops-doc');
  // A search result may be nested inside a closed category.
  for (let node = target; node; node = node.parentElement) {
    if (node.tagName === 'DETAILS') node.open = true;
  }
  target?.scrollIntoView({ block: 'start' });
}
const slug = text => 'doc-' + text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
// Sections of a document: each heading with the text below it.
function sections(markdown) {
  const result = [];
  for (const line of markdown.split(/\r?\n/)) {
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading || !result.length) result.push({ heading: heading ? heading[2].replace(/`/g, '') : '', lines: [] });
    else result.at(-1).lines.push(line);
  }
  return result;
}
function inline(text) {
  return h(text).replace(/`([^`]+)`/g, '<code translate="no">$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, href) => /^https?:/.test(href) ? `<a href="${href}" target="_blank" rel="noopener">${label}</a>` : label);
}
// Minimal Markdown: headings, paragraphs, lists, tables and code blocks.
export function markdownToHtml(markdown) {
  const lines = markdown.split(/\r?\n/), out = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^```/.test(line)) { const code = []; while (++index < lines.length && !/^```/.test(lines[index])) code.push(lines[index]); out.push(`<pre translate="no"><code>${h(code.join('\n'))}</code></pre>`); continue; }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) { const level = Math.min(4, heading[1].length + 1); out.push(`<h${level} id="${slug(heading[2].replace(/`/g, ''))}">${inline(heading[2])}</h${level}>`); continue; }
    if (/^\|/.test(line)) {
      const rows = [];
      for (; index < lines.length && /^\|/.test(lines[index]); index++) rows.push(lines[index]);
      index--;
      const cells = row => row.replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());
      const body = rows.filter(row => !/^\|[\s:|-]+\|$/.test(row));
      out.push(`<div class="table-scroll"><table><thead><tr>${cells(body[0]).map(cell => `<th>${inline(cell)}</th>`).join('')}</tr></thead><tbody>${body.slice(1).map(row => `<tr>${cells(row).map(cell => `<td>${inline(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line), items = [];
      for (; index < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[index]); index++) {
        let item = lines[index].replace(/^\s*([-*]|\d+\.)\s+/, '');
        while (index + 1 < lines.length && /^\s{2,}\S/.test(lines[index + 1]) && !/^\s*([-*]|\d+\.)\s+/.test(lines[index + 1])) item += ' ' + lines[++index].trim();
        items.push(`<li>${inline(item)}</li>`);
      }
      index--;
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }
    if (!line.trim()) continue;
    const paragraph = [line];
    while (index + 1 < lines.length && lines[index + 1].trim() && !/^(#{1,4}\s|```|\||\s*([-*]|\d+\.)\s)/.test(lines[index + 1])) paragraph.push(lines[++index]);
    out.push(`<p>${inline(paragraph.join(' '))}</p>`);
  }
  return out.join('\n');
}
function searchHits() {
  const words = foldSearch(help.query).match(/[\p{L}\p{N}]+/gu) || [];
  if (!words.length) return null;
  const hits = [];
  for (const item of help.documents || []) {
    for (const section of sections(help.texts[item.id] || '')) {
      const text = `${section.heading}\n${section.lines.join('\n')}`, folded = foldSearch(text);
      const keywords = foldSearch(item.keywords?.[section.heading] || '');
      if (!words.every(word => folded.includes(word) || keywords.includes(word))) continue;
      const at = folded.indexOf(words[0]), from = Math.max(0, at - 70);
      hits.push({ item, section, snippet: (from ? '…' : '') + text.slice(from, at + 130).replace(/\s+/g, ' ') + '…' });
    }
  }
  return hits;
}
// Show only the chapter list initially. Keep each procedure at its own searchable anchor.
export function helpArticle(id, markdown) {
  if (!['manual', 'workflows'].includes(id)) return markdownToHtml(markdown);
  const stack = [], html = [];
  for (const part of markdown.split(/(?=^#{2,4} )/m)) {
    const heading = part.match(/^(#{2,4}) (.+)/);
    if (!heading) { html.push(markdownToHtml(part)); continue; }
    const depth = heading[1].length, title = heading[2].trim();
    while (stack.at(-1) >= depth) { stack.pop(); html.push('</details>'); }
    if (depth === 3 && id === 'workflows') { html.push(markdownToHtml(part)); continue; }
    stack.push(depth);
    html.push(`<details id="${h(slug(title))}"><summary>${inline(title)}</summary>`, markdownToHtml(part.slice(heading[0].length)));
  }
  return html.join('') + '</details>'.repeat(stack.length);
}
function renderHelp() {
  const docs = help.documents || [];
  const tabs = docs.length ? viewTabs('ops-doc', docs.map(item => [item.id, item.title, docIcons[item.id] || 'note']), help.query ? '' : help.selected, 'Documents') : '';
  const hits = searchHits();
  const content = help.error ? `<p class="dialog-error" role="alert">${h(t(help.error))}</p>`
    : hits ? `<section class="panel"><div class="panel-header"><h2>${h(t('{count} sections found', { count: hits.length }))}</h2></div><ul class="ops-list">${hits.slice(0, 40).map(hit => `<li><button class="text-button" data-ops-hit="${h(hit.item.id)}#${h(slug(hit.section.heading))}" lang="${h(hit.item.language)}">${h(hit.section.heading || t(hit.item.title))}</button><span class="small muted">${h(t(hit.item.title))}</span><p class="small ops-snippet" lang="${h(hit.item.language)}">${h(hit.snippet)}</p></li>`).join('')}</ul></section>`
    : help.texts[help.selected] ? `<article class="panel ops-doc" lang="${h(docs.find(item => item.id === help.selected)?.language || 'en')}">${helpArticle(help.selected, help.texts[help.selected])}</article>` : `<p class="empty">${h(t('Loading…'))}</p>`;
  const search = `<label class="field ops-help-search"><span class="sr-only">${h(t('Search the documentation'))}</span><input id="ops-help-search" type="search" maxlength="100" value="${h(help.query)}" placeholder="${h(t('Search the documentation'))}"/></label>`;
  // Printing is the common action; reference data and the downtime snapshot are occasional.
  const controls = `<button class="secondary-button" data-ops-action="print-doc" title="${h(t('Print or save as PDF'))}">${h(t('Print'))}</button>${actionMenu(`<button type="button" data-reference-browser>${h(t('Reference data'))}</button><button type="button" data-ops-downtime>${h(t('Download downtime snapshot'))}</button>`, 'secondary-button')}`;
  return app.heading('Help', '', controls, tabs) + `<div class="stack ops-help">${search}${content}</div>`;
}

// --- Banner: environment (outside production) and the maintenance notice ---
let banner;
function installBanner() {
  banner = Object.assign(document.createElement('div'), { id: 'ops-banner', className: 'ops-banner', hidden: true });
  banner.setAttribute('role', 'status');
  document.body.append(banner);
  const refresh = () => app.api('ops/notice').then(data => { publicState = data; renderBanner(); }).catch(() => {});
  refresh();
  setInterval(refresh, 60e3);
  new MutationObserver(renderBanner).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
}
function renderBanner() {
  if (!banner) return;
  const parts = [publicState.environment !== 'production' ? environmentLabel(publicState.environment) : '', publicState.notice || ''].filter(Boolean);
  banner.hidden = !parts.length;
  banner.className = `ops-banner ${publicState.environment !== 'production' ? 'ops-banner-env' : ''}`;
  banner.classList.toggle('ops-environment-only', !publicState.notice);
  banner.textContent = parts.join(' · ');
}

// --- Character counters: "used / limit" next to every field with a length limit, while it is in use ---
function installCounters() {
  const update = target => {
    if (!target.matches?.('input[maxlength], textarea[maxlength]') || target.matches('[data-calendar-date]') || ['password', 'number', 'date', 'month', 'file', 'checkbox', 'radio'].includes(target.type)) return;
    let counter = target.nextElementSibling;
    if (!counter?.classList.contains('char-count')) {
      counter = Object.assign(document.createElement('small'), { className: 'char-count' });
      counter.setAttribute('aria-hidden', 'true');
      target.after(counter);
    }
    counter.textContent = `${target.value.length} / ${target.maxLength}`;
    counter.classList.toggle('full', target.value.length >= target.maxLength);
  };
  for (const type of ['focusin', 'input']) document.addEventListener(type, event => update(event.target));
}

// --- Archived badge for the chart's encounter list ---
export const encounterBadge = encounter => encounter.archived ? `<span class="ops-archived" title="${h(t('Archived {time}', { time: app.stamp(encounter.archived.archivedAt) }))}">${h(t('Archived'))}</span>` : '';

// --- Case export: chosen sections of one encounter (or all), optionally anonymised, as a printout or a JSON file ---
const exportSections = [['patient', 'Patient details'], ['diagnoses', 'Diagnoses'], ['notes', 'Documentation'], ['medications', 'Medications'], ['results', 'Lab results'], ['events', 'Events and orders'], ['imaging', 'Imaging']];
// SIM16 decision 10: exporting a case (or all encounters) needs the whole-record export right.
export const exportAction = () => app.state.role === 'clinician' && app.record() && allows(app.state.currentUser, 'exportRecord') ? `<button class="secondary-button" data-ops-export>${h(t('Export case'))}</button>` : '';
function exportDialog() {
  const record = app.record(), encounters = record.encounters;
  const selected = app.state.encounterId && app.state.encounterId !== 'all' ? app.state.encounterId : 'all';
  const templates = publicState.exportTemplates || [];
  app.openDialog('Export case', `<form id="ops-export-form" class="note-form">
    <label class="field">${h(t('Case'))}<span class="select-wrap"><select data-searchable id="ops-export-encounter"><option value="all">${h(t('All encounters'))}</option>${encounters.map(item => `<option value="${h(item.id)}" ${item.id === selected ? 'selected' : ''}>${app.r(item.label)} · ${app.date(item.start, { year: 'numeric' })}</option>`).join('')}</select></span></label>
    ${templates.length ? `<label class="field">${h(t('Template'))}<span class="select-wrap"><select data-searchable id="ops-export-template"><option value="">${h(t('Choose sections below'))}</option>${templates.map(item => `<option value="${h(item.id)}">${h(item.name)}</option>`).join('')}</select></span></label>` : ''}
    <fieldset class="ops-checks"><legend>${h(t('Sections'))}</legend>${exportSections.map(([id, label]) => `<label class="check-row"><input type="checkbox" name="ops-export-section" value="${id}" checked/><span>${h(t(label))}</span></label>`).join('')}</fieldset>
    <label class="check-row"><input type="checkbox" id="ops-export-anonymise"/><span>${h(t('Pseudonymise the case. Dates and free text may still identify the patient.'))}</span></label>
    <fieldset class="ops-checks"><legend>${h(t('Format'))}</legend><label class="check-row"><input type="radio" name="ops-export-format" value="print" checked/><span>${h(t('Printout (print or save as PDF)'))}</span></label><label class="check-row"><input type="radio" name="ops-export-format" value="json"/><span>${h(t('Data file (JSON)'))}</span></label></fieldset>
    ${app.state.currentUser?.admin ? `<div class="row wrap"><label class="field">${h(t('Save these choices as a template'))}<input id="ops-export-template-name" maxlength="40"/></label></div>` : ''}
    ${errorBox('ops-export-error')}</form>`,
  footer('ops-export-form', 'Export'), 'Patient chart');
}
function applyTemplate(id) {
  const template = (publicState.exportTemplates || []).find(item => item.id === id);
  if (!template) return;
  for (const input of app.dialog.querySelectorAll('[name="ops-export-section"]')) input.checked = template.sections.includes(input.value);
  app.dialog.querySelector('#ops-export-anonymise').checked = template.anonymise;
}
async function pseudonym(id) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${id}|${crypto.getRandomValues(new Uint32Array(1))[0]}`));
  return 'PSEUDO-' + [...new Uint8Array(digest)].slice(0, 5).map(byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}
// The case extract: the chosen sections of the record, filtered to one encounter unless all are chosen.
export async function caseExtract(record, { encounterId = 'all', sections = exportSections.map(([id]) => id), anonymise = false, exportedBy = null } = {}) {
  const inCase = item => encounterId === 'all' || item.encounterId === encounterId || (item.encounterId == null && encounterId === record.encounters.find(entry => entry.status === 'Active')?.id);
  const patient = record.patient, alias = anonymise ? await pseudonym(patient.id) : patient.id;
  const names = anonymise ? [patient.id, patient.name, ...patient.name.split(/\s+/).filter(part => part.length > 2), patient.personalCode].filter(Boolean) : [];
  const scrub = value => typeof value === 'string' ? names.reduce((text, name) => text.split(name).join(t('[patient]')), value)
    : Array.isArray(value) ? value.map(scrub) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([key]) => !anonymise || !['patientId', 'contact', 'nextOfKin', 'identityDocument', 'personalCode', 'author', 'authorId', 'by', 'byId', 'signedBy', 'signedById', 'exportedBy'].includes(key)).map(([key, item]) => [key, scrub(item)])) : value;
  const extract = { system: 'EHIS demo', exportedAt: new Date().toISOString(), exportedBy, pseudonymised: anonymise, patientId: alias, encounter: encounterId === 'all' ? null : record.encounters.find(item => item.id === encounterId) || null };
  if (sections.includes('patient')) extract.patient = anonymise ? { pseudonym: alias, sex: patient.sex, ageGroup: `${Math.floor(patient.age / 10) * 10}–${Math.floor(patient.age / 10) * 10 + 9}` } : { name: patient.name, personalCode: patient.personalCode, dob: patient.dob, sex: patient.sex, contact: patient.contact, allergies: patient.allergies, conditions: patient.conditions, bloodType: patient.bloodType };
  if (sections.includes('diagnoses')) extract.diagnoses = (record.diagnoses || []).filter(inCase);
  if (sections.includes('notes')) extract.notes = record.notes.filter(inCase);
  if (sections.includes('medications')) extract.medications = record.medications.filter(inCase);
  if (sections.includes('results')) extract.results = (record.observations || []).filter(inCase);
  if (sections.includes('events')) extract.events = record.events.filter(inCase);
  if (sections.includes('imaging')) extract.imaging = (record.imaging || []).filter(inCase);
  return scrub(extract);
}
async function runExport(form) {
  const sections = [...form.querySelectorAll('[name="ops-export-section"]:checked')].map(input => input.value);
  const notice = form.querySelector('#ops-export-error');
  if (!sections.length) { notice.textContent = t('Choose at least one section.'); notice.hidden = false; return; }
  const options = { encounterId: form.querySelector('#ops-export-encounter').value, sections, anonymise: form.querySelector('#ops-export-anonymise').checked, exportedBy: app.state.currentUser?.name || null };
  const templateName = form.querySelector('#ops-export-template-name')?.value.trim();
  if (templateName) {
    try {
      const status = await app.api('ops/status');
      const template = { id: `tpl-${Date.now().toString(36)}`, name: templateName, sections, anonymise: options.anonymise };
      await app.api('ops/config', { ...status.config, exportTemplates: [...(status.config.exportTemplates || []).filter(item => item.name !== templateName), template].slice(-20) }, 'PUT');
      publicState.exportTemplates = [...(publicState.exportTemplates || []).filter(item => item.name !== templateName), template];
    } catch (error) { notice.textContent = t(error.message); notice.hidden = false; return; }
  }
  // The server checks exportRecord and logs the disclosure before handing over the whole record.
  let record;
  try { ({ record } = await app.api(`patients/${encodeURIComponent(app.record().patient.id)}/extract`)); } catch (error) { notice.textContent = t(error.message); notice.hidden = false; return; }
  const extract = await caseExtract(record, options);
  const name = `case-${extract.patientId}-${options.encounterId}`;
  if (form.querySelector('[name="ops-export-format"]:checked').value === 'json') download(`${name}.json`, JSON.stringify(extract, null, 2), 'application/json');
  else printExtract(extract);
  app.closeDialog();
  app.feedback(options.anonymise ? 'Pseudonymised case exported.' : 'Case exported.');
  app.render();
}
function printExtract(extract) {
  const rows = (items, columns) => items?.length ? `<table><thead><tr>${columns.map(([, label]) => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${items.map(item => `<tr>${columns.map(([key]) => `<td>${h(typeof item[key] === 'object' && item[key] !== null ? JSON.stringify(item[key]) : key === 'time' || key === 'start' ? (item[key] ? app.stamp(item[key]) : '') : (key === 'detail' ? plainText(recordText(item[key] ?? '')) : recordText(item[key] ?? '')))}</td>`).join('')}</tr>`).join('')}</tbody></table>` : `<p>${h(t('None recorded.'))}</p>`;
  const section = (title, body) => `<h2>${h(t(title))}</h2>${body}`;
  const patient = extract.patient ? `<dl>${Object.entries(extract.patient).map(([key, value]) => `<dt>${h(t({ name: 'Name', personalCode: 'Personal identification code', dob: 'Date of birth', sex: 'Sex', contact: 'Contact', allergies: 'Allergies', conditions: 'Conditions', bloodType: 'Blood type', pseudonym: 'Pseudonym', ageGroup: 'Age group' }[key] || key))}</dt><dd>${h(Array.isArray(value) ? value.map(recordText).join(', ') : value && typeof value === 'object' ? Object.values(value).filter(item => item && typeof item !== 'object').join(', ') : recordText(value ?? '—'))}</dd>`).join('')}</dl>` : '';
  const html = `<!doctype html><html lang="${getLanguage()}"><head><meta charset="utf-8"><title>${h(t('Case extract'))}</title><link rel="stylesheet" href="./print-extract.css"></head><body>
    <p class="demo">${h(t('Demo system · fictional data'))}</p><h1>${h(t('Case extract'))} · ${h(extract.patientId)}</h1><p>${h(t('Exported {time} by {name}.', { time: app.stamp(extract.exportedAt), name: extract.exportedBy || '—' }))}${extract.pseudonymised ? ' ' + h(t('Pseudonymised.')) : ''}</p>
    ${extract.encounter ? `<p><strong>${app.r(extract.encounter.label)}</strong> · ${app.stamp(extract.encounter.start)}${extract.encounter.end ? ' – ' + app.stamp(extract.encounter.end) : ''} · ${app.r(extract.encounter.reason || '')}</p>` : ''}
    ${extract.patient ? section('Patient details', patient) : ''}
    ${extract.diagnoses ? section('Diagnoses', rows(extract.diagnoses, [['code', 'Code'], ['kind', 'Kind'], ['certainty', 'Certainty'], ['status', 'Status']])) : ''}
    ${extract.notes ? section('Documentation', extract.notes.map(note => `<h3>${h(note.title)} · ${app.stamp(note.time)}</h3><p><em>${h(note.author || '')}</em></p>${richText(note.body || '')}`).join('') || `<p>${h(t('None recorded.'))}</p>`) : ''}
    ${extract.medications ? section('Medications', rows(extract.medications, [['name', 'Medicine'], ['dose', 'Dose'], ['route', 'Route'], ['frequency', 'Frequency'], ['status', 'Status']])) : ''}
    ${extract.results ? section('Lab results', rows(extract.results, [['time', 'Time'], ['testId', 'Test'], ['value', 'Value']])) : ''}
    ${extract.events ? section('Events and orders', rows(extract.events, [['time', 'Time'], ['label', 'Event'], ['detail', 'Details'], ['status', 'Status']])) : ''}
    ${extract.imaging ? section('Imaging', rows(extract.imaging, [['time', 'Time'], ['label', 'Examination'], ['status', 'Status']])) : ''}</body></html>`;
  const frame = Object.assign(document.createElement('iframe'), { className: 'ops-print-frame', title: t('Case extract') });
  document.body.append(frame);
  frame.srcdoc = html;
  frame.addEventListener('load', () => { frame.contentWindow.print(); setTimeout(() => frame.remove(), 60e3); }, { once: true });
}
