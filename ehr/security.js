import { t, applyDefaultLanguage, recordText, localeTag } from './i18n.js';
import { permissionDefinitions, roleLabels, clinicalRoles, supportRoles, accessLevels, patientFieldDefinitions, documentAccessDefinitions, allows, isCareAssistant } from './permissions.js';
import { addButton, footer, h, icon, errorBox, field, select, richText } from './views.js';
import { noteServices } from './note-access.js';
import { studies, kinds as specialtyKinds, contactKey, disclosureContacts, refusedContact } from './specialties.js';
import { documentSections, documentTitles } from './discharge.js';
import { chatModels, chatEfforts } from './settings.js';
import { staffPicker, setStaffPickerValues } from './staff-search.js';
import { getDemoNow } from './model.js';
import { releaseBases, accessReasonText, readAccessReason } from './access-log.js';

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
  const container = form.closest('dialog, main');
  const submit = container.querySelector('#signin-submit');
  submit.hidden = !form.dataset.method;
  for (const button of container.querySelectorAll('.signin-accounts [data-user]')) {
    button.setAttribute('aria-pressed', String(button.dataset.user === form.dataset.account));
  }
  const account = signInInfo?.accounts?.find(item => item.id === form.dataset.account);
  submit.textContent = account ? t('Sign in as {name}', { name: account.name }) : t('Sign in');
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
  const label = submit.textContent;
  submit.disabled = true;
  submit.setAttribute('aria-busy', 'true');
  submit.textContent = t('Signing in…');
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
    submit.removeAttribute('aria-busy');
    submit.textContent = label;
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

// The base selects shared screens and workflow rules. It is not a second job title.
export function workAreaLabel(base) {
  if (!base) return t('No clinical work area');
  if (base === 'physiotherapist') return t('Ward and worklist');
  if (base === 'nurse') return t('Nursing care');
  if (base === 'radiologist') return t('Radiology');
  return t(roleLabels[base] || base);
}
export function adminRoles() {
  const { state } = context;
  const rows = (state.roles || []).map(role => `<tr><td><button class="text-button" data-role-edit="${h(role.id)}"><strong>${h(t(role.label))}</strong></button>${role.builtIn ? '' : ` <span class="badge neutral">${h(t('Added'))}</span>`}</td><td>${h(workAreaLabel(role.basedOn))}</td><td>${h(role.permissions.map(rightLabel).join(', ') || t('None'))}</td><td>${h(role.idleMinutes ? t('{minutes} min', { minutes: role.idleMinutes }) : t('Organisation default'))}</td><td>${h(role.adGroup || '—')}</td></tr>`).join('');
  return `<section class="panel" aria-label="${h(t('Roles'))}"><div class="panel-header spread wrap"><p>${h(t('Roles can share a work area and have different rights. Rights from multiple roles add up.'))}</p>${addButton('Add role', 'data-role-edit=""')}</div>
    <div class="table-scroll"><table><thead><tr><th>${h(t('Role'))}</th><th>${h(t('Work area'))}</th><th>${h(t('Rights'))}</th><th>${h(t('Sign out after inactivity'))}</th><th>${h(t('Directory group'))}</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}
function editRole(id) {
  const { state, openDialog, dialog } = context;
  const role = state.roles.find(item => item.id === id) || { id: '', label: '', basedOn: 'nurse', permissions: [], adGroup: '', idleMinutes: null };
  const options = ['', ...clinicalRoles, ...supportRoles].map(item => [item, workAreaLabel(item)]);
  const accessLabels = { none: 'No access', read: 'Read only', write: 'Read and write' };
  const accessFields = (property, title, definitions) => `<details><summary>${h(t(title))}</summary><div class="field-grid">${Object.entries(definitions).map(([key, label]) => `<label class="field">${h(t(label))}<span class="select-wrap"><select data-role-access="${property}" data-access-key="${h(key)}">${accessLevels.map(level => `<option value="${level}" ${(role[property]?.[key] ?? 'write') === level ? 'selected' : ''}>${h(t(accessLabels[level]))}</option>`).join('')}</select></span></label>`).join('')}</div></details>`;
  openDialog(id ? 'Edit role' : 'Add role', `<form id="role-form" class="note-form" data-role="${h(id)}">
    ${id ? '' : `<label class="field">${h(t('Role code'))}<input id="role-id" maxlength="31" pattern="[a-z][a-z0-9-]{1,30}" required spellcheck="false"/><small class="muted">${h(t('Lowercase letters, digits and hyphens, for example ward-pharmacist.'))}</small></label>`}
    <label class="field">${h(t('Name'))}<input id="role-label" maxlength="60" required value="${h(id ? role.label : '')}"/></label>
    <label class="field">${h(t('Work area'))}<span class="select-wrap"><select id="role-based" ${role.builtIn ? 'disabled' : ''}>${options.map(([value, label]) => `<option value="${h(value)}" ${value === (role.basedOn || '') ? 'selected' : ''}>${h(label)}</option>`).join('')}</select></span></label>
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
  'signin.succeeded': 'Signed in', 'signin.failed': 'Sign-in failed', 'signin.locked': 'Sign-in locked', signout: 'Signed out', 'session.idleExpired': 'Signed out after inactivity', 'secondCheck.confirmed': 'Second check confirmed',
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

// SIM17: release of information (e.g. a police request): the recipient, the legal basis and the chosen documents are logged,
// and only those documents print. Signed notes, imaging reports, operation notes, specialty records (such as the involuntary
// treatment and restraint records for a court) and signed discharge documents of the chart can be chosen.
const done = ['Voided', 'Draft', 'Awaiting signature'];
// A specialty record as it is released: its filled fields, then its timed entries; staff by name, courts by name.
export function specialtyBody(item, formatTime = stamp) {
  const people = context?.state.demoUsers || [], courts = context?.state.specialties?.catalogues?.courts || [];
  const shown = (field, value) => {
    if (value === null || value === undefined || value === '' || value === false || (Array.isArray(value) && !value.length)) return null;
    if (field.type === 'datetime') return h(formatTime(value));
    if (field.type === 'area') return richText(value);
    if (field.type === 'number') return h(new Intl.NumberFormat(localeTag()).format(value));
    if (field.type === 'check') return h(t('Yes'));
    const label = entry => field.source === 'courts' ? courts.find(court => court.id === entry)?.label || entry : field.key.endsWith('Id') ? people.find(person => person.id === entry)?.name || entry : field.labels?.[entry] || entry;
    return h([value].flat().map(entry => t(label(entry))).join(', '));
  };
  const pairs = (fields, values) => fields.map(field => [field, shown(field, values[field.key])]).filter(([, text]) => text !== null);
  const definition = specialtyKinds[item.kind];
  const details = pairs(definition.fields, item.values);
  if (['restraint', 'involuntary'].includes(item.kind)) {
    details.push([{ label: 'Status' }, h(t(item.status))]);
    if (item.endedAt) details.push([{ label: 'End' }, h(formatTime(item.endedAt))]);
    if (item.endedBy) details.push([{ label: 'Ended by' }, h(item.endedBy)]);
    if (item.statusReason || item.endReason) details.push([{ label: 'Reason for ending' }, h(item.statusReason || item.endReason)]);
    if (item.debrief) details.push([{ label: 'Debrief with patient and staff' }, h(item.debrief)]);
    if (item.restraintDebrief) {
      const { time, by, note } = item.restraintDebrief;
      details.push([{ label: 'Debrief time' }, `${h(formatTime(time))} · ${h(by)}`]);
      details.push([{ label: 'Debrief with patient and staff' }, h(note).replace(/\r?\n/g, '<br>')]);
    }
  }
  return `<dl class="source-details">${details.map(([field, text]) => `<dt>${h(t(field.label))}</dt><dd>${text}</dd>`).join('')}</dl>`
    + ((item.entries || []).length ? `<ul class="small">${item.entries.map(entry => `<li>${pairs(definition.entries, entry).map(([field, text]) => `${h(t(field.label))}: ${text}`).join(' · ')} · ${h(entry.by)}</li>`).join('')}</ul>` : '');
}
export const releasableDocuments = record => [
  ...(record.notes || []).filter(note => !done.includes(note.status) && note.body).map(note => ({ id: note.id, time: note.eventTime || note.time, label: note.title || note.kind, by: note.author, psychiatric: noteServices(note).includes('psychiatry'), body: richText(note.body) })),
  ...(record.imaging || []).filter(item => item.findings || item.impression).map(item => ({ id: item.id, time: item.time, label: item.title, by: item.author, body: [item.findings, item.impression].filter(Boolean).map(text => richText(recordText(text))).join('') })),
  ...(record.events || []).filter(event => event.operationId && event.result).map(event => ({ id: event.operationId, time: event.time, label: event.label, by: '', body: `<p>${h(event.result)}</p>` })),
  ...(record.specialties || []).filter(item => !['Draft', 'Entered in error'].includes(item.status) && specialtyKinds[item.kind]).map(item => ({ id: item.id, time: item.createdAt, label: t(specialtyKinds[item.kind].title), by: item.author, body: specialtyBody(item), psychiatric: specialtyKinds[item.kind].group === 'psychiatry' })),
  // shortcut: a discharge document releases its narrative sections; its structured diagnosis and lab rows print from Discharge.
  ...(record.dischargeDocuments || []).filter(doc => !doc.external && doc.status === 'Signed' && documentSections[doc.kind]).map(doc => ({ id: doc.id, time: doc.signedAt, label: t(documentTitles[doc.kind]), by: doc.author, body: documentSections[doc.kind].filter(([key]) => doc.sections?.[key]).map(([key, label]) => `<h4>${h(t(label))}</h4>${richText(doc.sections[key])}`).join('') })),
].toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
export const releaseAction = (note = null) => {
  const record = context?.record();
  if (context.state.role !== 'clinician' || !record || record.restricted || !allows(context.state.currentUser, 'exportRecord')) return '';
  if (note && (!note.body || done.includes(note.status))) return '';
  return `<button class="secondary-button" data-security-action="release"${note ? ` data-release-note="${h(note.id)}"` : ''}>${h(note ? t('Release this entry') : t('Release of information'))}</button>`;
};
// Information given (or declined) by phone or in person is logged as a disclosure; the patient sees it in the portal.
export const toldAction = () => {
  const record = context?.record(), user = context.state.currentUser;
  return context.state.role === 'clinician' && record && !record.restricted && user?.baseRoles?.length && !isCareAssistant(user) ? `<button class="secondary-button" data-security-action="told">${h(t('Log call or disclosure'))}</button>` : '';
};
// Contact persons with their information permission; choosing one fills the recipient.
const contactList = people => people.length ? `<ul class="small">${people.map(({ name, relation, role, information }) =>
  `<li><button type="button" class="source-link" data-told-name="${h(name)}" data-denied="${information === 'No'}">${h(name)}</button> · ${h(recordText(relation || role || ''))}${information === 'No' ? ` · <span class="badge red">${h(t('No information'))}</span>` : information === 'Yes' ? ` · ${h(t('May receive information'))}` : ''}</li>`).join('')}</ul>` : '';
function showTold() {
  const patient = context.record().patient, people = disclosureContacts(patient);
  const list = contactList(people) || `<p class="small muted">${h(t('No contact persons recorded.'))}</p>`;
  const options = [['', h(t('Choose the basis or Declined'))], ...['Patient consent', 'Declined', ...releaseBases.filter(item => item !== 'Patient consent')].map(item => [item, h(t(item))])];
  context.openDialog('Log call or disclosure', `<form id="told-form" data-patient="${h(patient.id)}" class="stack">${context.patientIdentity(patient, true)}
    <p class="small muted">${h(t('For phone calls and information given in person. Copies of documents go through Release of information.'))}</p>${list}
    ${field('Recipient', '<input id="told-recipient" maxlength="160" required autocomplete="off"/>')}
    <p class="small muted">${h(t('Check consent and its scope before giving information.'))}</p>
    <p id="told-warning" role="alert" class="warning" hidden>${h(t('The contact is marked No information. Check the basis and record what actually happened.'))}</p>
    ${field('Basis', select('told-basis', 'Basis', options, '', 'required'))}
    ${field('Call or disclosure time (Tallinn)', '<input id="told-time" type="datetime-local" aria-describedby="told-time-hint"/>')}
    <span id="told-time-hint" class="small muted">${h(t('Leave blank to use the current time.'))}</span>
    ${field('Details', '<textarea id="told-detail" rows="2" maxlength="300" placeholder="' + h(t('What was said, or that nothing was confirmed')) + '"></textarea>')}${errorBox()}</form>`, footer('told-form', 'Save'), 'Information given');
}
// Log the actual outcome even when a disclosure was made in error.
function checkRecipient(form) {
  const key = contactKey(form.querySelector('#told-recipient').value);
  const refused = [...form.querySelectorAll('[data-told-name]')].some(item => item.dataset.denied === 'true' && contactKey(item.dataset.toldName) === key);
  form.querySelector('#told-warning').hidden = !refused;
  form.querySelector('#told-basis').value = refused ? 'Declined' : '';
}
async function saveTold(form) {
  const error = form.querySelector('#dialog-error');
  if (form.dataset.saving || form.dataset.patient !== context.record()?.patient.id) return;
  const body = { action: 'told', recipient: form.querySelector('#told-recipient').value.trim(), basis: form.querySelector('#told-basis').value, detail: form.querySelector('#told-detail').value.trim() };
  const occurredAt = form.querySelector('#told-time').value;
  if (occurredAt) body.occurredAt = occurredAt;
  form.dataset.saving = 'true';
  try {
    const { id } = await context.api(`patients/${encodeURIComponent(form.dataset.patient)}/disclosure`, body);
    if (!form.isConnected) return;
    context.closeDialog(true);
    context.feedback(t(body.basis === 'Declined' ? 'Refusal logged ({id}).' : 'Disclosure logged ({id}).', { id }));
    context.render();
  } catch (failure) {
    delete form.dataset.saving;
    error.textContent = t(failure.message);
    error.hidden = false;
  }
}
export const stayAction = (access = false) => context.state.role === 'clinician' && allows(context.state.currentUser, 'exportRecord')
  ? `<button type="button" class="secondary-button" data-security-action="stay-certificate"${access ? ' data-stay-access hidden' : ''}>${h(t('Hospital stay certificate'))}</button>` : '';

const stayDay = date => new Intl.DateTimeFormat(localeTag(), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Tallinn' }).format(new Date(date + 'T12:00Z'));

async function showStayCertificate(button) {
  const { dialog, state, api } = context;
  const access = button.hasAttribute('data-stay-access') && dialog.querySelector('#access-form');
  const id = access ? access.dataset.for : context.record()?.patient.id;
  const reason = access && readAccessReason(access);
  if (!id || (access && reason?.kind !== 'release') || button.disabled) return;
  const hospitalId = state.hospitalId, userId = state.currentUser.id;
  const current = () => hospitalId === state.hospitalId && userId === state.currentUser?.id;
  const path = 'patients/' + encodeURIComponent(id);
  button.disabled = true;
  try {
    if (access) await api(path + '/access', { reason });
    if (!current() || (access && !access.isConnected)) return;
    const { name, hospital, stays } = await api(path + '/stay-certificate');
    if (!current() || (access ? !access.isConnected : id !== context.record()?.patient.id)) return;
    const title = 'Hospital stay certificate';
    const choices = stays.map(stay => [stay.encounterId, h(stayDay(stay.from) + ' – ' + stayDay(stay.until))]);
    const identity = `<strong>${h(name)}</strong> · ${h(recordText(hospital))}`;
    const form = 'stay-certificate-form';
    context.openDialog(title, `<form id="${form}" class="stack"><p>${identity}</p>
      ${choices.length ? `${field('Hospital admission', select('stay-encounter', 'Hospital admission', [['', h(t('Choose a stay'))], ...choices], choices.length === 1 ? choices[0][0] : '', 'required'))}
      <p class="small">${h(t('For the patient only. The certificate shows the patient’s name, hospital and dates.'))}</p>
      <label class="check-row"><input type="checkbox" required id="stay-verified"/> ${h(t('I verified the patient’s identity and request for this certificate.'))}</label>` :
      `<p>${h(t('No completed inpatient stays at this hospital.'))}</p>`}${errorBox()}</form>`, choices.length ? footer(form, 'Release and print') : '');
    const sheet = dialog.querySelector('#' + form);
    sheet.addEventListener('submit', async event => {
      event.preventDefault();
      const stay = stays.find(row => row.encounterId === sheet.querySelector('#stay-encounter').value);
      if (!current() || !stay || sheet.dataset.saving) return;
      sheet.dataset.saving = 'true';
      try {
        const issued = await api(path + '/disclosure', { action: 'stay-certificate', ...stay, name, hospital, verified: sheet.querySelector('#stay-verified').checked });
        if (!current() || !sheet.isConnected) return;
        context.closeDialog(true);
        context.openDialog(title, `<div data-release-sheet data-stay-certificate class="stack">
          <div class="print-header"><strong>${h(recordText(issued.hospital))}</strong> · ${h(t('Demonstration document with fictional data'))}</div>
          <p>${h(t('{name} stayed in this hospital from {from} to {until}.', { name: issued.name, from: stayDay(issued.from), until: stayDay(issued.until) }))}</p>
          <p>${h(t('Issued'))} · ${h(stayDay(issued.issued))}</p></div>`);
        printRelease();
      } catch (error) {
        const notice = sheet.querySelector('#dialog-error');
        notice.hidden = false;
        notice.textContent = t(error.message);
      } finally { delete sheet.dataset.saving; }
    });
  } catch (error) { context.feedback(error.message, true); }
  finally { button.disabled = false; }
}

function showRelease(noteId) {
  const record = context.record();
  const documents = releasableDocuments(record).filter(item => !noteId || item.id === noteId);
  if (noteId && documents.length !== 1) return;
  const bases = [['', h(t('Choose a legal basis'))], ...releaseBases.map(item => [item, h(t(item))])];
  const rows = documents.map(item => `<label class="check-row"><input type="checkbox" name="release-document" value="${h(item.id)}"${noteId ? ' checked' : ''}${item.psychiatric ? ' data-psychiatric' : ''}/> ${h(recordText(item.label))} · ${stamp(item.time)}${item.by ? ` · ${h(recordText(item.by))}` : ''} <small class="muted">${h(snippet(item.body))} · ${h(item.id)}</small></label>`).join('');
  // Only police requests can be logged without documents. Other releases may describe a scope limit.
  context.openDialog('Release of information', `<form id="release-form" class="stack" data-patient-id="${h(record.patient.id)}">${context.patientIdentity()}<p class="small muted">${h(t('Copies of documents for a recipient outside the care team. Log phone calls and information given in person with Log call or disclosure.'))}</p><div id="release-history"></div>${contactList(disclosureContacts(record.patient))}${field('Recipient', '<input id="release-recipient" maxlength="160" required autocomplete="off" placeholder="' + h(t('Organisation, person and case number')) + '"/>')}<p id="release-contact-warning" role="alert" class="warning" hidden>${h(t('The patient refused information to this contact. Patient consent does not cover this release.'))}</p>${field('Legal basis', select('release-basis', 'Legal basis', bases, '', 'required'))}<div id="release-decision-row">${field('Decision', '<input id="release-decision" maxlength="200" placeholder="' + h(t('For example: Refused: no court order or patient consent')) + '"/>')}</div><label class="check-row" id="release-print-row"><input type="checkbox" id="release-print"/> ${h(t('Print the selected documents after recording the release'))}</label><fieldset class="stack"><legend>${h(t('Documents to release'))}</legend>${rows || `<p class="empty">${h(t('No signed documents to release.'))}</p>`}</fieldset><p class="feedback warning" id="release-warning" hidden>${h(t('The selection includes psychiatric records. A police request alone does not allow their release: it needs a court order or the patient’s consent.'))}</p>${errorBox()}</form>`, footer('release-form', 'Record release'), 'Records office');
  updateRelease(context.dialog.querySelector('#release-form'));
  releaseHistory(record.patient.id);
}
// Earlier releases, refusals and verbal disclosures, newest first, so a repeated request is decided consistently.
async function releaseHistory(patientId) {
  let releases;
  try { ({ releases } = await context.api(`patients/${encodeURIComponent(patientId)}/disclosure`)); } catch { return; }
  const box = context.dialog.querySelector('#release-history');
  if (!box || !releases.length || context.dialog.querySelector('#release-form')?.dataset.patientId !== patientId) return;
  box.innerHTML = `<details><summary>${h(t('Earlier releases and refusals ({count})', { count: releases.length }))}</summary><ul class="small">${releases.map(item =>
    `<li>${stamp(item.after?.occurredAt || item.time)} · ${h(accessReasonText(item.after, stamp))} · ${h(item.userName || '')}</li>`).join('')}</ul></details>`;
}
const snippet = html => {
  const text = new DOMParser().parseFromString(html || '', 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
};
// Never suggest that a refusal prints or releases documents.
function updateRelease(form) {
  const police = form.querySelector('#release-basis').value === 'Police request';
  const chosen = !!form.querySelector('[name="release-document"]:checked');
  const decision = form.querySelector('#release-decision');
  decision.placeholder = police && !chosen ? t('For example: Refused: no court order or patient consent') : t('Optional: describe any limits on the release');
  form.querySelector('#release-print-row').hidden = !chosen;
  const submit = context.dialog.querySelector('button[form="release-form"][type="submit"]');
  submit.textContent = police && !chosen ? t('Record refusal')
    : chosen && form.querySelector('#release-print').checked ? t('Release and print') : t('Record release');
  const refused = !!refusedContact(context.record().patient, form.querySelector('#release-recipient').value);
  form.querySelector('#release-contact-warning').hidden = !refused;
  const psychiatric = police && !!form.querySelector('[name="release-document"][data-psychiatric]:checked');
  form.querySelector('#release-warning').hidden = !psychiatric;
  submit.disabled = psychiatric || (refused && form.querySelector('#release-basis').value === 'Patient consent') || !!form.dataset.saving;
}
async function release(form) {
  const record = context.record(), error = form.querySelector('#dialog-error');
  if (!record || record.patient.id !== form.dataset.patientId) { error.textContent = t('Open the original patient chart and try again.'); error.hidden = false; return; }
  const scope = [...form.querySelectorAll('[name="release-document"]:checked')].map(input => input.value);
  const recipient = form.querySelector('#release-recipient').value.trim(), basis = form.querySelector('#release-basis').value;
  const decision = form.querySelector('#release-decision').value.trim();
  const printAfter = form.querySelector('#release-print').checked;
  error.hidden = true;
  if (!scope.length && (basis !== 'Police request' || !decision)) { error.textContent = t(basis === 'Police request' ? 'Choose the documents to release, or record the decision on the request.' : 'Choose the documents to release.'); error.hidden = false; return; }
  if (form.dataset.saving) return;
  form.dataset.saving = 'true';
  const submit = context.dialog.querySelector('button[form="release-form"][type="submit"]');
  submit.disabled = true;
  try { await context.api(`patients/${encodeURIComponent(record.patient.id)}/disclosure`, { action: 'released', recipient, basis, scope, ...(decision ? { decision } : {}) }); }
  catch (failure) { error.textContent = t(failure.message); error.hidden = false; return; }
  finally { delete form.dataset.saving; if (form.isConnected) updateRelease(form); }
  if (!form.isConnected || context.record()?.patient.id !== record.patient.id) return;
  if (!scope.length || !printAfter) {
    context.closeDialog(true);
    context.feedback(scope.length ? 'The release is logged.' : 'The request and its decision are logged.');
    return;
  }
  const chosen = releasableDocuments(record).filter(item => scope.includes(item.id));
  context.openDialog('Release of information', `<div data-release-sheet><div class="print-only print-header"><strong>${h(t('Taara Regional Hospital'))}</strong><span>${h(t('Demonstration document with fictional data'))}</span></div>${context.patientIdentity(record.patient, true)}<dl class="source-details"><dt>${h(t('Recipient'))}</dt><dd>${h(recipient)}</dd><dt>${h(t('Legal basis'))}</dt><dd>${h(t(basis))}</dd><dt>${h(t('Released by'))}</dt><dd>${h(context.state.currentUser.name)} · ${stamp(getDemoNow())}</dd></dl>${chosen.map(item => `<section class="report-block"><h3>${h(recordText(item.label))}</h3><p class="small">${stamp(item.time)}${item.by ? ` · ${h(recordText(item.by))}` : ''}</p>${item.body}</section>`).join('')}</div>`, `<button class="primary-button" data-security-action="release-print">${h(t('Print'))}</button>`, 'Records office');
  context.feedback('The release is logged.');
  printRelease();
}
function printRelease() { document.body.classList.add('printing-document'); print(); }
const stamp = value => context.stamp(value);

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
  // A second copy must go through the verified release again.
  window.addEventListener('afterprint', () => {
    if (dialog.open && dialog.querySelector('[data-stay-certificate]')) context.closeDialog(true);
  });
  // Printing a chart discloses it: logged like an export, with the addressee a printed letter names (data-print-recipient).
  window.addEventListener('beforeprint', () => {
    const recipient = dialog.open ? dialog.querySelector('[data-print-recipient]')?.value.trim().slice(0, 160) : '';
    if (dialog.open && dialog.querySelector('[data-release-sheet]')) return; // logged as the release
    if (state.currentUser && state.patientId) api(`patients/${encodeURIComponent(state.patientId)}/disclosure`, { action: 'printed', ...(recipient ? { recipient } : {}) }).catch(() => {});
  });
  for (const area of [root, dialog]) {
    area.addEventListener('input', event => {
      if (event.target.id === 'told-recipient') return checkRecipient(event.target.form);
      if (event.target.id === 'release-recipient') return updateRelease(event.target.form);
      if (!event.target.matches('#signin-user, #signin-password, #signin-personal-code, #signin-phone')) return;
      const form = event.target.closest('#signin-form');
      if (event.target.id !== 'signin-phone') delete form.dataset.account;
      resetSignIn(form);
    });
    area.addEventListener('change', event => {
      if (event.target.name === 'access-reason') {
        const button = dialog.querySelector('[data-stay-access]');
        if (button) button.hidden = event.target.value !== 'release';
      }
      if (event.target.closest('#release-form')) return updateRelease(event.target.closest('#release-form'));
      if (event.target.id !== 'signin-certificate') return;
      const form = event.target.closest('#signin-form');
      form.dataset.account = event.target.value;
      resetSignIn(form);
    });
    area.addEventListener('submit', event => {
      if (event.target.id === 'signin-form') { event.preventDefault(); submitSignIn(event.target); }
      if (event.target.id === 'role-form') { event.preventDefault(); saveRole(event.target); }
      if (event.target.id === 'release-form') { event.preventDefault(); release(event.target); }
      if (event.target.id === 'told-form') { event.preventDefault(); saveTold(event.target); }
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
      else if (target.dataset.securityAction === 'stay-certificate') showStayCertificate(target);
      else if (target.dataset.securityAction === 'release') showRelease(target.dataset.releaseNote);
      else if (target.dataset.securityAction === 'told') showTold();
      else if (target.dataset.toldName && target.form?.id === 'release-form') {
        target.form.querySelector('#release-recipient').value = target.dataset.toldName;
        updateRelease(target.form);
        target.form.querySelector('#release-basis').focus();
      }
      else if (target.dataset.toldName) {
        target.form.querySelector('#told-recipient').value = target.dataset.toldName;
        checkRecipient(target.form);
        target.form.querySelector('#told-basis').focus();
      }
      else if (target.dataset.securityAction === 'release-print') printRelease();
      else if (target.dataset.action === 'sign-out') context.signOut();
    }, true);
  }
}
