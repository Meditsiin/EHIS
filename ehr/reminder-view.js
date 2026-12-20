import { t } from './i18n.js';
import { getDemoNow } from './model.js';
import { canRemind, reminderDue, reminderTime } from './reminders.js';
import { h, icon, field, footer, errorBox, showError, badge } from './views.js';

let app;
export function reminderButton(user, patientId, hidden = false) {
  return canRemind(user) ? `<button type="button" class="secondary-button" data-remind="${h(patientId)}" ${hidden ? 'hidden' : ''}>${icon('clock')}${h(t('Remind me'))}</button>` : '';
}

function reminders() {
  const { currentUser, role, teamwork } = app.state;
  if (role !== 'clinician' || !canRemind(currentUser)) return [];
  return (teamwork?.reminders || []).filter(row => {
    const record = app.chart(row.patientId);
    return row.byId === currentUser.id && record && !record.restricted;
  });
}

function showReminder(patientId, row) {
  const record = app.chart(patientId);
  if (!record || record.restricted) return;
  const choices = [[1, 'Tomorrow'], [2, 'In 2 days'], [3, 'In 3 days'], [7, 'In 1 week']];
  if (row) choices.unshift([0, 'In 1 hour']);
  const form = `<form id="reminder-form" class="stack">
    ${app.patientIdentity(record.patient, true)}
    ${row?.note ? `<p class="reminder-note">${h(row.note)}</p>` : ''}
    <div class="row wrap">${choices.map(([days, label]) => `<button type="button" class="secondary-button" data-reminder-days="${days}">${h(t(label))}</button>`).join('')}</div>
    ${app.timeField('reminder-time', 'Reminder date and time', reminderTime(getDemoNow(), row ? 0 : 1))}
    ${row ? '' : field('Reminder note (optional)', '<input id="reminder-note" maxlength="240"/>')}
    ${errorBox()}
  </form>`;
  app.openDialog(row ? 'Snooze' : 'Remind me', form, footer('reminder-form', row ? 'Snooze' : 'Set reminder'), 'My reminders');
  const input = app.dialog.querySelector('#reminder-time');
  for (const button of app.dialog.querySelectorAll('[data-reminder-days]')) {
    button.addEventListener('click', () => {
      input.value = app.formatInputTime(reminderTime(getDemoNow(), Number(button.dataset.reminderDays)));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  app.dialog.querySelector('#reminder-form').addEventListener('submit', event => {
    event.preventDefault();
    let dueAt;
    try { dueAt = app.readInputTime('#reminder-time'); }
    catch (error) { showError(error); input.focus(); return; }
    if (!dueAt || Date.parse(dueAt) <= Date.parse(getDemoNow())) {
      showError('Choose a future reminder time.'); input.focus(); return;
    }
    const path = row ? `teamwork/reminders/${row.id}/snooze` : 'teamwork/reminders';
    const details = row ? { expectedVersion: row.version } : { note: app.dialog.querySelector('#reminder-note').value };
    app.saveChange(path, { patientId, dueAt, ...details }, row ? 'Reminder snoozed.' : 'Reminder saved.',
      { errorId: 'dialog-error', keepDialog: true, afterSave: app.returnFromReminder });
  });
}

function reminderItem(row, now) {
  const due = reminderDue(row, now);
  const discharged = row.dischargedAt;
  return `<article class="work-task" data-reminder="${h(row.id)}"><div>
    <strong>${h(app.chart(row.patientId).patient.name)}</strong> ${due ? badge('Due', 'amber') : ''}
    ${discharged ? badge('Discharged before follow-up', 'amber') : ''}
    <p>${app.stamp(row.dueAt)}</p>${row.note ? `<p class="reminder-note">${h(row.note)}</p>` : ''}
    </div><div class="work-task-actions">
    <button class="secondary-button" data-patient="${h(row.patientId)}">${h(t('Open chart'))}</button>
    <button class="secondary-button" data-reminder-snooze>${h(t('Snooze'))}</button>
    <button class="text-button" data-reminder-done>${h(t('Done'))}</button></div></article>`;
}

export function reminderPanel() {
  const now = getDemoNow(), rows = reminders().toSorted((a, b) =>
    Number(reminderDue(b, now)) - Number(reminderDue(a, now)) || Date.parse(a.dueAt) - Date.parse(b.dueAt));
  return rows.length ? `<section class="panel"><div class="panel-header"><h2 class="row">${icon('clock')}${h(t('My reminders'))}</h2></div>
    <div class="work-task-list">${rows.map(row => reminderItem(row, now)).join('')}</div></section>` : '';
}

export function dueCount() {
  const now = getDemoNow();
  return reminders().filter(row => reminderDue(row, now)).length;
}

export function reminderAlert(count = dueCount()) {
  if (!count || app.state.module === 'care' && app.state.careView === 'teamwork') return '';
  return `<div class="feedback warning critical-banner"><strong>${h(t('Follow-up reminders due ({count})', { count }))}</strong>
    <button type="button" class="secondary-button" data-care="teamwork">${h(t('My reminders'))}</button></div>`;
}

// Refresh just the reminder surfaces. A running clock must never replace a note or reset navigation.
function update(changed = false) {
  const alert = app.root.querySelector('[data-reminder-alert]');
  if (!alert) return;
  const count = dueCount();
  if (!changed && alert.dataset.count === String(count)) return;
  if (alert.dataset.count !== String(count)) {
    alert.dataset.count = String(count);
    alert.innerHTML = reminderAlert(count);
    const badge = app.root.querySelector('[data-team-count]');
    if (badge) {
      const total = Number(badge.dataset.teamCount) + count;
      badge.hidden = total === 0;
      badge.textContent = total;
    }
  }
  const panel = app.root.querySelector('[data-reminder-panel]');
  if (panel) panel.innerHTML = reminderPanel();
}

let refreshing = false;
async function refresh() {
  const { teamwork, currentUser } = app.state;
  if (refreshing || document.hidden || !canRemind(currentUser) || !teamwork?.reminders?.length) return;
  refreshing = true;
  try {
    const rows = await app.api('teamwork/reminders');
    if (teamwork !== app.state.teamwork || currentUser !== app.state.currentUser) return;
    if (JSON.stringify(rows) === JSON.stringify(teamwork.reminders)) return;
    teamwork.reminders = rows;
    update(true);
  } catch { /* Session handling covers expired access. Retry on the next poll. */ }
  finally { refreshing = false; }
}

export function installReminders(context) {
  app = context;
  const click = event => {
    const button = event.target.closest('button');
    if (!button || !canRemind(app.state.currentUser)) return;
    if (button.dataset.remind) return showReminder(button.dataset.remind);
    if (!button.matches('[data-reminder-snooze],[data-reminder-done]')) return;
    const row = reminders().find(item => item.id === button.closest('[data-reminder]').dataset.reminder);
    if (!row) return;
    if (button.hasAttribute('data-reminder-snooze')) return showReminder(row.patientId, row);
    app.saveChange(`teamwork/reminders/${row.id}/done`, { patientId: row.patientId, expectedVersion: row.version }, 'Reminder completed.');
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  setInterval(() => { if (!document.hidden && app.state.teamwork?.reminders?.length) update(); }, 5000);
  setInterval(refresh, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
