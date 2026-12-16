import { t, applyDefaultLanguage } from './i18n.js';
import { permissionDefinitions, roleLabels, clinicalRoles, supportRoles, accessLevels, patientFieldDefinitions, documentAccessDefinitions } from './permissions.js';
import { addButton, footer, h, icon, errorBox } from './views.js';
import { studies } from './specialties.js';
import { chatModels, chatEfforts } from './settings.js';
import { staffPicker, setStaffPickerValues } from './staff-search.js';

// Security in the browser (r1-security): the sign-in page, demo second factors, sign-out after inactivity,
// browser error reporting, the role editor, security events and unusual activity in the audit log, log and record exports.
let context = null, reported = 0;

export const roleLabel = (id, roles = context?.state.roles || []) => t(roles.find(role => role.id === id)?.label || roleLabels[id] || id);
export const rightLabel = id => t(permissionDefinitions[id]?.label || id);

const signInMethods = [['id-card', 'ID-card', 'idCard'], ['smart-id', 'Smart-ID', 'smartId'], ['mobile-id', 'Mobile-ID', 'mobileId'], ['password', 'Password', 'key']];
// Only development and test offer the card and phone methods: they are stand-ins that sign in without a credential.
// Elsewhere, the shared demo included, only password sign-in exists.
function signInForm(info) {
  const methods = info.demo ? signInMethods : signInMethods.filter(([method]) => method === 'password');
  return `<form id="signin-form" class="note-form signin-form" novalidate>
    <div class="signin-methods" role="group" aria-label="${h(t('Sign-in method'))}">${methods.map(([method, label, symbol]) => `<button type="button" class="signin-method" data-signin-method="${method}" aria-pressed="false" aria-controls="signin-fields">${icon(symbol)}<span>${h(t(label))}</span></button>`).join('')}</div>
    <div id="signin-fields" class="stack" hidden></div>
    <div id="signin-second" class="stack" hidden></div>
    ${errorBox('signin-error')}
  </form>`;
}
function signInAccounts(info) {
  if (!info.accounts?.length) return '';
  return `<section class="signin-accounts"><h2>${h(t('Demo accounts'))}</h2>
    <p class="small muted">${h(info.demoPassword ? t('Choose a demo account to fill in the selected sign-in method. The default password is {password}.', { password: info.demoPassword }) : t('Choose a demo account to fill in its user name, then enter the demo password.'))}</p>
    <div class="role-options">${info.accounts.map(account => `<button type="button" data-user="${h(account.id)}"><strong>${h(account.name)}</strong><span>${h((account.roles || [account.role]).map(id => roleLabel(id)).join(', '))}</span>${account.id === info.currentUser?.id ? `<span>${h(t('Signed in'))}</span>` : account.ownPassword ? `<span>${h(t('Own password'))}</span>` : ''}</button>`).join('')}</div></section>`;
}
let signInInfo = null;
// Full page when nobody is signed in (first visit, sign-out, inactivity).
export function showSignInPage(info, message = '') {
  const { root, state } = context;
  context.clearNoteDrafts();
  if (context.dialog.open) context.closeDialog(true);
  signInInfo = info;
  state.currentUser = null;
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.textSize;
  delete document.documentElement.dataset.density;
  if (info.defaultLanguage) applyDefaultLanguage(info.defaultLanguage);
  root.innerHTML = `<main class="main signin-page"><section class="panel signin-panel"><div class="panel-header"><div><h1>${h(t('Sign in'))}</h1><p>${h(t('EHIS · Estonian Health Information System · local demo'))}</p></div></div>
    <div class="panel-body stack">${message ? `<p class="feedback" role="status">${h(t(message))}</p>` : ''}${signInForm(info)}<button type="submit" form="signin-form" id="signin-submit" class="primary-button" hidden>${h(t('Sign in'))}</button>${signInAccounts(info)}<p class="small muted">${h(t('We log sign-ins, chart access and changes with your account and network address for security and audit review. Ask your administrator about retention and access to your data.'))}</p></div></section></main>`;
  root.querySelector('[data-signin-method]').focus();
}
function resetSignIn(form) {
  const box = form.querySelector('#signin-second');
  box.hidden = true;
  box.innerHTML = '';
  delete box.dataset.challenge;
  delete box.dataset.code;
  form.querySelector('#signin-error').hidden = true;
  form.closest('dialog, main').querySelector('#signin-submit').hidden = !form.dataset.method;
}
function selectSignInMethod(form, method) {
  if (!signInMethods.some(([id]) => id === method)) return;
  form.dataset.method = method;
  for (const button of form.querySelectorAll('[data-signin-method]')) button.setAttribute('aria-pressed', String(button.dataset.signinMethod === method));
  const fields = form.querySelector('#signin-fields');
  if (method === 'password') {
    fields.innerHTML = `<label class="field">${h(t('User name'))}<input id="signin-user" autocomplete="username" maxlength="60" required spellcheck="false" autocapitalize="off"/></label>
      <label class="field">${h(t('Password'))}<input id="signin-password" type="password" autocomplete="current-password" maxlength="128" required/></label>`;
  } else if (method === 'id-card') {
    fields.innerHTML = `<p class="small muted">${h(t('Insert your ID-card into the reader. Choose a demo certificate to simulate card detection.'))}</p>
      ${staffPicker('signin-certificate', 'Demo ID-card certificate', signInInfo.accounts, null, { required: true })}`;
  } else {
    fields.innerHTML = `<label class="field">${h(t('Personal identification code'))}<input id="signin-personal-code" inputmode="numeric" maxlength="11" pattern="[0-9]{11}" required spellcheck="false"/></label>
      ${method === 'mobile-id' ? `<label class="field">${h(t('Mobile-ID phone number'))}<input id="signin-phone" type="tel" autocomplete="tel" placeholder="+372…" maxlength="16" required/></label>` : ''}
      <p class="small muted">${h(t('Local demo: choose a demo account to use its fictional personal code. No real electronic ID request is sent.'))}</p>`;
  }
  fields.hidden = false;
  resetSignIn(form);
  if (form.dataset.account) fillAccount(form, form.dataset.account);
  else fields.querySelector('input:not([type=hidden]), select').focus();
}
function fillAccount(form, id) {
  const account = signInInfo?.accounts.find(item => item.id === id);
  if (!account) return;
  if (!form.dataset.method) selectSignInMethod(form, 'password');
  if (form.dataset.method === 'password') {
    form.querySelector('#signin-user').value = account.id;
    form.querySelector('#signin-password').value = account.ownPassword ? '' : signInInfo.demoPassword || '';
  } else if (form.dataset.method === 'id-card') setStaffPickerValues(form, 'signin-certificate', [account.id]);
  else form.querySelector('#signin-personal-code').value = account.personalCode;
  for (const input of form.querySelectorAll('#signin-fields input:not([data-staff-search])')) input.dispatchEvent(new Event('input', { bubbles: true }));
  form.dataset.account = id;
  resetSignIn(form);
  (form.dataset.method === 'password' && (account.ownPassword || !signInInfo.demoPassword) ? form.querySelector('#signin-password') : form.querySelector('#signin-phone') || form.closest('dialog, main').querySelector('#signin-submit')).focus();
}
function showSecondFactor(form, authenticator) {
  const box = form.querySelector('#signin-second');
  if (box.hidden) {
    box.innerHTML = `<label class="field">${h(t('One-time code'))}<input id="signin-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"/></label>
      ${authenticator ? `<div class="demo-authenticator small"><strong>${h(t(authenticator.code ? 'Demo authenticator' : 'Add this key to your authenticator app'))}</strong>${authenticator.code ? `<span>${h(t('Current code: {code}', { code: authenticator.code }))}</span>` : ''}<span class="muted">${h(t('Key for an authenticator app: {secret}', { secret: authenticator.secret }))}</span></div>` : ''}`;
    box.hidden = false;
  }
  box.querySelector('#signin-code').focus();
}
async function submitSignIn(form, confirm = false) {
  const { api, applyWorkspace, render, feedback, dialog, closeDialog } = context;
  const method = form.dataset.method;
  if (!method || form.inert) return;
  const error = form.querySelector('#signin-error'), box = form.querySelector('#signin-second');
  if (box.dataset.challenge && !confirm) { box.querySelector('[data-phone-confirm]').focus(); return; }
  const invalid = (selector, message) => { error.textContent = t(message); error.hidden = false; form.querySelector(selector).focus(); };
  error.hidden = true;
  let body;
  if (method === 'password') {
    const userId = form.querySelector('#signin-user').value.trim(), code = form.querySelector('#signin-code')?.value.trim();
    if (!userId) return invalid('#signin-user', 'Enter your user name.');
    body = { userId, password: form.querySelector('#signin-password').value, ...(code ? { code } : {}) };
  } else if (method === 'id-card') {
    const userId = form.querySelector('#signin-certificate').value;
    if (!userId) return invalid('#signin-certificate-search', 'Choose a demo ID-card certificate.');
    body = { userId };
  } else {
    const personalCode = form.querySelector('#signin-personal-code').value.trim();
    if (!/^[0-9]{11}$/.test(personalCode)) return invalid('#signin-personal-code', 'Enter an 11-digit personal code.');
    body = { personalCode };
    if (method === 'mobile-id') {
      body.phone = form.querySelector('#signin-phone').value.trim();
      if (!/^\+[0-9]{7,15}$/.test(body.phone)) return invalid('#signin-phone', 'Enter a phone number with country code.');
    }
    if (confirm) Object.assign(body, { challengeId: box.dataset.challenge, verificationCode: box.dataset.code, confirmed: true });
  }
  const container = form.closest('dialog, main'), submit = container.querySelector('#signin-submit'), accounts = container.querySelector('.signin-accounts');
  submit.disabled = true;
  form.inert = true;
  accounts.inert = true;
  try {
    const data = await api(method === 'password' ? 'session' : 'session/' + method, body);
    if (data.demo) {
      box.dataset.challenge = data.challengeId; box.dataset.code = data.verificationCode;
      box.innerHTML = `<p class="feedback" role="status">${h(t('Verification code: {code}', { code: data.verificationCode }))}</p><p class="small muted">${h(t('Demo: compare this code on your phone, then confirm. No real phone request is sent.'))}</p><button type="button" class="secondary-button" data-phone-confirm="${h(method)}">${h(t('Confirm on phone (demo)'))}</button>`;
      box.hidden = false;
      submit.hidden = true;
      return;
    }
    if (dialog.open) closeDialog();
    applyWorkspace(data);
    context.signedIn();
    feedback(t('Signed in as {name}.', { name: data.currentUser.name }));
    render();
  } catch (failure) {
    if (!form.isConnected) return;
    if (failure.data?.code === 'second_factor') showSecondFactor(form, failure.data.authenticator);
    else resetSignIn(form);
    error.textContent = t(failure.message);
    error.hidden = false;
  } finally {
    submit.disabled = false;
    form.inert = false;
    accounts.inert = false;
    if (form.isConnected) box.querySelector('input, button')?.focus();
  }
}
// A chart outside the care relationship: identification only until a reason is logged.
export const restrictedNotice = patient => `<section class="panel"><div class="panel-header"><div><h1>${h(patient.name)}</h1><p>${h(patient.id)}</p></div></div><div class="panel-body stack">
  <p>${h(t('This chart is outside your care team, ward and bookings, so its clinical content is not shown.'))}</p>
  <p class="small muted">${h(t('Give a reason to open it. The opening is logged and checked for unusual activity.'))}</p>
  <div><button class="primary-button" data-open-chart="${h(patient.id)}">${h(t('Open chart'))}</button></div></div></section>`;

// Administration > Roles: roles are data; seeded roles keep their work area, new ones choose the clinical role they work as.
export function adminRoles() {
  const { state } = context;
  const rows = (state.roles || []).map(role => `<tr><td><button class="text-button" data-role-edit="${h(role.id)}"><strong>${h(t(role.label))}</strong></button>${role.builtIn ? '' : ` <span class="badge neutral">${h(t('Added'))}</span>`}</td><td>${h(role.basedOn ? roleLabel(role.basedOn) : t('No clinical work area'))}</td><td>${h(role.permissions.map(rightLabel).join(', ') || t('None'))}</td><td>${h(role.idleMinutes ? t('{minutes} min', { minutes: role.idleMinutes }) : t('Organisation default'))}</td><td>${h(role.adGroup || '—')}</td></tr>`).join('');
  return `<section class="panel"><div class="panel-header spread wrap"><div><h2>${h(t('Roles'))}</h2><p>${h(t('Each role is a set of rights. A person can hold several roles; their rights add up.'))}</p></div>${addButton('Add role', 'data-role-edit=""')}</div>
    <div class="table-scroll"><table><thead><tr><th>${h(t('Role'))}</th><th>${h(t('Works as'))}</th><th>${h(t('Rights'))}</th><th>${h(t('Sign out after inactivity'))}</th><th>${h(t('Directory group'))}</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}
function editRole(id) {
  const { state, openDialog, dialog } = context;
  const role = state.roles.find(item => item.id === id) || { id: '', label: '', basedOn: 'nurse', permissions: [], adGroup: '', idleMinutes: null };
  const options = [['', t('No clinical work area')], ...[...clinicalRoles, ...supportRoles].map(item => [item, roleLabel(item)])];
  const accessLabels = { none: 'No access', read: 'Read only', write: 'Read and write' };
  const accessFields = (property, title, definitions) => `<details><summary>${h(t(title))}</summary><div class="field-grid">${Object.entries(definitions).map(([key, label]) => `<label class="field">${h(t(label))}<span class="select-wrap"><select data-role-access="${property}" data-access-key="${h(key)}">${accessLevels.map(level => `<option value="${level}" ${(role[property]?.[key] ?? 'write') === level ? 'selected' : ''}>${h(t(accessLabels[level]))}</option>`).join('')}</select></span></label>`).join('')}</div></details>`;
  openDialog(id ? 'Edit role' : 'Add role', `<form id="role-form" class="note-form" data-role="${h(id)}">
    ${id ? '' : `<label class="field">${h(t('Role code'))}<input id="role-id" maxlength="31" pattern="[a-z][a-z0-9-]{1,30}" required spellcheck="false"/><small class="muted">${h(t('Lowercase letters, digits and hyphens, for example ward-pharmacist.'))}</small></label>`}
    <label class="field">${h(t('Name'))}<input id="role-label" maxlength="60" required value="${h(id ? role.label : '')}"/></label>
    <label class="field">${h(t('Works as'))}<span class="select-wrap"><select id="role-based" ${role.builtIn ? 'disabled' : ''}>${options.map(([value, label]) => `<option value="${h(value)}" ${value === (role.basedOn || '') ? 'selected' : ''}>${h(label)}</option>`).join('')}</select></span></label>
    <fieldset><legend>${h(t('Rights'))}</legend><div class="choice-list">${Object.keys(permissionDefinitions).map(key => `<label><input type="checkbox" name="role-right" value="${h(key)}" ${role.permissions.includes(key) ? 'checked' : ''}/><span>${h(rightLabel(key))}</span></label>`).join('')}</div></fieldset>
    ${accessFields('fieldAccess', 'Patient field access', patientFieldDefinitions)}
    ${accessFields('documentAccess', 'Clinical note types', documentAccessDefinitions)}
    <details><summary>${h(t('AI chat access'))}</summary>
      <p class="small muted">${h(t('Only models for the active service are available. Clear all models to disable chat for this role. Grants from assigned clinical roles combine per model.'))}</p>
      <fieldset><legend>${h(t('Allowed chat models'))}</legend><div class="choice-list">${chatModels.map(([id, label]) => `<label><input type="checkbox" name="role-chat-model" value="${id}" ${(role.chatModels ?? ['default']).includes(id) ? 'checked' : ''}/><span>${h(t(label))}</span></label>`).join('')}</div></fieldset>
      <label class="field">${h(t('Maximum thinking effort'))}<span class="select-wrap"><select id="role-chat-effort">${chatEfforts.map(([id, label]) => `<option value="${id}" ${(role.chatEffort ?? 'medium') === id ? 'selected' : ''}>${h(t(label))}</option>`).join('')}</select></span></label>
    </details>
    <p class="small muted">${h(t('Access from clinical roles adds up. A more permissive role can restore access. Named-reader restrictions still apply to notes.'))}</p>
    <label class="field">${h(t('Sign out after inactivity (minutes)'))}<input id="role-idle" type="number" min="1" max="720" step="1" inputmode="numeric" value="${h(role.idleMinutes ?? '')}" placeholder="${h(t('Organisation default'))}"/></label>
    <label class="field">${h(t('Directory group'))}<input id="role-group" maxlength="120" value="${h(role.adGroup)}" placeholder="CN=EHR-Nurses,OU=Groups"/></label>
    <label class="check-row"><input type="checkbox" id="role-study-only" ${Array.isArray(role.studyIds) ? 'checked' : ''}/><span>${h(t('Limit this role to enrolled study patients'))}</span></label>
    <fieldset><legend>${h(t('Permitted studies'))}</legend><div class="choice-list">${studies.map(study => `<label><input type="checkbox" name="role-study" value="${h(study.id)}" ${role.studyIds?.includes(study.id) ? 'checked' : ''}/><span>${h(t(study.label))}</span></label>`).join('')}</div></fieldset>
    ${errorBox('role-error')}</form>`,
  footer('role-form', 'Save role'), 'Administration');
  dialog.querySelector(id ? '#role-label' : '#role-id').focus();
}
function saveRole(form) {
  const { state, saveChange } = context;
  const id = form.dataset.role || form.querySelector('#role-id').value.trim();
  const role = state.roles.find(item => item.id === form.dataset.role);
  const idle = form.querySelector('#role-idle').value.trim();
  saveChange('admin/roles/' + encodeURIComponent(id), {
    label: form.querySelector('#role-label').value.trim(), basedOn: role?.builtIn ? role.basedOn : form.querySelector('#role-based').value || null,
    permissions: [...form.querySelectorAll('input[name="role-right"]:checked')].map(input => input.value), adGroup: form.querySelector('#role-group').value.trim(), idleMinutes: idle ? Number(idle) : null,
    studyIds: form.querySelector('#role-study-only').checked ? [...form.querySelectorAll('[name="role-study"]:checked')].map(input => input.value) : null,
    chatModels: [...form.querySelectorAll('[name="role-chat-model"]:checked')].map(input => input.value),
    chatEffort: form.querySelector('#role-chat-effort').value,
    ...Object.fromEntries(['fieldAccess', 'documentAccess'].map(property => [property, Object.fromEntries([...form.querySelectorAll(`[data-role-access="${property}"]`)].map(input => [input.dataset.accessKey, input.value]))])),
  }, 'Role saved.', { method: 'PUT', errorId: 'role-error' });
}

// Security events and unusual activity, shown in the audit log beside the saved changes.
const securityTitles = {
  'profile.defaultsChanged': 'Personal defaults changed',
  'profile.phrasesChanged': 'Quick phrases changed',
  'profile.shortcutRemoved': 'Recent patient shortcut removed',
  'signin.succeeded': 'Signed in', 'signin.failed': 'Sign-in failed', 'signin.locked': 'Sign-in locked', signout: 'Signed out', 'session.idleExpired': 'Signed out after inactivity',
  'request.refused': 'Request refused', 'server.error': 'Server error', 'client.error': 'Browser error', 'log.exported': 'Log exported', 'sync.unverified': 'Change log continued from an unsigned entry', 'sync.rewritten': 'A partner hospital’s change log was rewritten or shortened', 'sync.missing': 'The change log lacks entries a partner hospital saw', 'sync.settingsSent': 'Staff settings sent to a partner hospital', 'password.changed': 'Password changed', 'password.changeRefused': 'Password change refused',
};
const alertTitles = { reasonOpenings: 'Many charts opened with a reason', emergencyOpenings: 'Emergency access used repeatedly', patientViewers: 'Chart opened by many people', failedSignIns: 'Repeated failed sign-ins', failedSignInsAddress: 'Failed sign-ins for several accounts from one address', refusals: 'Many refused requests' };
export const isSecurityEntry = entry => ['security', 'alert'].includes(entry.entityType);
export const securityTitle = entry => h(t(entry.entityType === 'alert' ? alertTitles[entry.rule] || entry.rule : securityTitles[entry.action] || entry.action));
export function securityConcerns(entry, patientName) {
  if (entry.entityType === 'alert') return [entry.patientId ? patientName(entry.patientId) : entry.userName || entry.account || entry.ip, t('{count} times', { count: entry.count })].filter(Boolean).join(' · ');
  return [entry.account && !entry.userName ? entry.account : null, entry.ip, entry.route && `${entry.method} ${entry.route}`, entry.status].filter(Boolean).join(' · ');
}
export const securityDetails = entry => Object.fromEntries(Object.entries(entry).filter(([key, value]) => !['id', 'entityType', 'patientId', 'before', 'after'].includes(key) && value !== null && value !== undefined));
export async function alertEntries() {
  const { alerts } = await context.api('admin/alerts');
  return { entries: alerts.map((alert, index) => ({ ...alert, id: `ALERT-${index + 1}`, entityType: 'alert', action: `alert.${alert.rule}`, patientId: alert.patientId || '' })), next: null };
}
export const auditTools = () => `<div class="row wrap audit-tools"><button class="secondary-button" data-security-action="audit-export" data-format="csv">${h(t('Export CSV'))}</button><button class="secondary-button" data-security-action="audit-export" data-format="json">${h(t('Export JSON'))}</button><button class="secondary-button" data-security-action="audit-verify">${h(t('Check log integrity'))}</button></div>`;

function download(name, type, text) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
async function exportAudit(format) {
  const { feedback, render, auditQuery } = context;
  try {
    const query = auditQuery();
    query.set('format', format);
    download(`audit-${new Date().toISOString().slice(0, 10)}.${format}`, format === 'csv' ? 'text/csv' : 'application/json', await context.fetchExport('admin/audit?' + query));
    feedback('The audit log was exported.');
  } catch (error) { feedback(error.message, true); }
  render();
}
async function verifyLogs() {
  const { api, feedback, render } = context;
  try {
    const result = await api('admin/audit/verify');
    const broken = Object.entries(result).filter(([, value]) => !value.intact);
    const total = Object.values(result).reduce((sum, value) => sum + value.rows, 0);
    feedback(broken.length ? t('Log integrity check failed: {logs}. The first changed entry is {id}.', { logs: broken.map(([name]) => name).join(', '), id: broken[0][1].brokenAt }) : t('All {count} log entries are intact.', { count: total }), broken.length > 0);
  } catch (error) { feedback(error.message, true); }
  render();
}
async function exportRecord(patientId) {
  const { feedback, render } = context;
  try {
    download(`${patientId}-record.json`, 'application/json', await context.fetchExport(`patients/${encodeURIComponent(patientId)}/extract`));
    feedback('The record was exported. The export is logged.');
  } catch (error) { feedback(error.message, true); }
  render();
}

// Browser errors go to the server's technical log (at most ten per page load).
function report(message, source, line) {
  if (reported++ >= 10) return;
  fetch('/api/ehr/client-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: String(message || 'Unknown error').slice(0, 500), source: String(source || location.pathname).slice(0, 500), ...(Number.isInteger(line) ? { line } : {}) }) }).catch(() => {});
}

export function installSecurity(options) {
  context = options;
  const { root, dialog, state, api } = options;
  window.addEventListener('error', event => report(event.message, event.filename, event.lineno));
  window.addEventListener('unhandledrejection', event => report(event.reason?.message || event.reason, 'promise'));
  // Printing a chart discloses it: logged like an export.
  window.addEventListener('beforeprint', () => { if (state.currentUser && state.patientId) api(`patients/${encodeURIComponent(state.patientId)}/disclosure`, { action: 'printed' }).catch(() => {}); });
  for (const area of [root, dialog]) {
    area.addEventListener('input', event => {
      if (!event.target.matches('#signin-user, #signin-password, #signin-personal-code, #signin-phone')) return;
      const form = event.target.closest('#signin-form');
      if (event.target.id !== 'signin-phone') delete form.dataset.account;
      resetSignIn(form);
    });
    area.addEventListener('change', event => {
      if (event.target.id !== 'signin-certificate') return;
      const form = event.target.closest('#signin-form');
      form.dataset.account = event.target.value;
      resetSignIn(form);
    });
    area.addEventListener('submit', event => {
      if (event.target.id === 'signin-form') { event.preventDefault(); submitSignIn(event.target); }
      if (event.target.id === 'role-form') { event.preventDefault(); saveRole(event.target); }
    });
    area.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target) return;
      const form = target.closest('dialog, main')?.querySelector('#signin-form');
      if (form?.inert) return;
      if (target.dataset.signinMethod && form) selectSignInMethod(form, target.dataset.signinMethod);
      else if (target.dataset.user !== undefined && form) { event.stopPropagation(); fillAccount(form, target.dataset.user); }
      else if (target.dataset.phoneConfirm && form) submitSignIn(form, true);
      else if (target.dataset.roleEdit !== undefined) editRole(target.dataset.roleEdit);
      else if (target.dataset.securityAction === 'audit-export') exportAudit(target.dataset.format);
      else if (target.dataset.securityAction === 'audit-verify') verifyLogs();
      else if (target.dataset.securityAction === 'export-record') { event.stopPropagation(); exportRecord(target.dataset.patient); }
      else if (target.dataset.action === 'sign-out') context.signOut();
    }, true);
  }
}
