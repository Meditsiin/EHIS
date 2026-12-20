// Named patient messaging, ISBAR duty handover and the department staff calendar.
import { reminderPanel } from './reminder-view.js';
import { consultantRoster, installConsultantRoster } from './consultant-roster.js';
import { coverageView, installCoverage } from './coverage-view.js';
import { t, recordText } from './i18n.js';
import { roleLabels } from './permissions.js';
import { getDemoNow, tallinnDate, formulary, warningText, vitalSummary } from './model.js';
import { departments } from './wards.js';
import { holidayOn } from './outpatient.js';
import { escalationActive, canTeamwork, managesRoster, hoursOf, monthOf, replacements, restWarnings, staffReport, reorderQuantity, stockReplacements, outOfStock } from './teamwork.js';
import { addButton, viewTabs, pageHeading, badge, icon, h, r, field, select, searchableSelect, footer, errorBox, decimal, decimalInput, decimalText, panel } from './views.js';
import { patientPicker, patientLabel } from './patient-search.js';
import { staffPicker, staffPickerValues } from './staff-search.js';
import { calendarDays, calendarNavigation, handleCalendarNavigation } from './scheduling.js';
let app;
const data = () => app.state.teamwork || { messages: [], handovers: [], shifts: [], absences: [], swaps: [], events: [], notices: [], stock: [], stockOrders: [] };
const ui = () => app.state.teamworkUi ||= { tab: 'messages', unitId: app.state.currentUser?.headOf || 'medicine', month: tallinnDate(getDemoNow()).slice(0, 7) };
const people = () => (app.state.demoUsers || []).filter(canTeamwork);
// SIM14 4L1: the laboratory also sends messages, so names come from every staff member.
const personName = id => (app.state.demoUsers || []).find(person => person.id === id)?.name || id;
const user = () => app.state.currentUser;
const patient = id => app.records().find(record => record.patient.id === id);
const input = (id, value = '', extra = '') => `<input id="${id}" value="${h(value)}" ${extra}/>`;
const button = (label, attr) => `<button class="secondary-button" ${attr}>${h(t(label))}</button>`;
const rowsOf = () => [...data().shifts, ...data().absences, ...data().events];
const tabIcons = { messages: 'mail', handovers: 'clipboard', roster: 'calendar', report: 'chart', stock: 'pill' };
const patientLink = id => `<button class="source-link" data-patient="${h(id)}">${h(patient(id)?.patient.name || id)}</button>`;
const participants = row => `${h(personName(row.senderId))} → ${h(personName(row.recipientId))}`;
const markRead = attr => `<button class="text-button row" ${attr}>${icon('check')}${h(t('Mark read'))}</button>`;

function emptyPanel(symbol, label, action = '') {
  return `<section class="panel tw-empty">
    <span class="empty-icon">${icon(symbol)}</span><h2>${h(t(label))}</h2>${action}
  </section>`;
}

function notes() {
  const unread = data().notices.filter(row => !row.readAt).toReversed();
  if (!unread.length) return '';
  // Keep alerts and requests visible even with many routine updates.
  const routine = ['New patient message', 'Staff schedule published', 'Department event published', 'Medical duty handover accepted', 'A task you assigned was completed'];
  const { updates = [], alerts = [] } = Object.groupBy(unread, row => routine.includes(row.label) ? 'updates' : 'alerts');
  const shown = alerts.length ? 0 : 2;
  const older = updates.slice(shown);
  const notice = row => `<article class="work-task">
    <div><strong>${h(t(row.label))}</strong>
      ${row.label === 'Allergy found after identification' ? patientLink(row.sourceId) : ''}
      ${row.reference ? `<div class="tw-meta">${h(t('Review reference'))}: ${h(row.reference)}</div>` : ''}
      <div class="tw-meta">${app.stamp(row.at)}</div>
    </div>
    <div class="work-task-actions">
      ${row.label === 'Review consultation coverage' ? button('Consultation coverage', `data-coverage-view="coverage" data-cover-unit="${h(row.unitId)}"`) : ''}
      ${markRead(`data-tw-notice="${h(row.id)}"`)}
    </div></article>`;
  return `<section class="panel tw-notices">
    <div class="panel-header"><h2 class="row">${icon('list')}${h(t('Staff notifications'))} <span class="badge">${unread.length}</span></h2></div>
    ${alerts.map(notice).join('')}${updates.slice(0, shown).map(notice).join('')}
    ${older.length ? `<button class="text-button row" data-tw-more aria-expanded="${!!ui().moreNotices}" aria-controls="tw-older">
      ${icon('chevronDown')}${h(t('Other notifications ({count})', { count: older.length }))}
    </button><div id="tw-older" ${ui().moreNotices ? '' : 'hidden'}>${older.map(notice).join('')}</div>` : ''}
  </section>`;
}
// Duty handover is medical work; the staff indicator report is for department heads; nurses and heads keep the department stock.
export const teamworkTabs = me => [['messages', 'Messages to colleagues'], ['handovers', 'Medical duty handover'], ['roster', 'Staff schedule'], ['report', 'Staff indicator report'], ['stock', 'Department stock (demo)']]
  .filter(([id]) => me?.admin === true || Boolean(me?.headOf) || (id === 'handovers' ? ['doctor', 'resident'].includes(me?.role) : id === 'report' ? false : id === 'stock' ? ['nurse', 'pharmacist'].includes(me?.role) : true));
export function renderConsultants() {
  ui();
  return consultantRoster(app);
}
export function renderTeamwork() {
  const view = ui(), tabs = teamworkTabs(user());
  if (!tabs.some(([id]) => id === view.tab)) view.tab = tabs[0][0];
  const body = view.tab === 'messages' ? messages() : view.tab === 'handovers' ? handovers() : view.tab === 'stock' ? stock() : view.tab === 'report' ? report() : roster();
  const unread = data().messages.filter(row => !row.readAt && row.recipientId === user().id).length;
  return `${pageHeading(h(t('Teamwork')), viewTabs('tw-tab', tabs.map(([id, label]) => [id, label, tabIcons[id], id === 'messages' && unread]), view.tab, 'Teamwork'))}
    <div class="teamwork stack">
      <div class="tw-layout ${['messages', 'handovers'].includes(view.tab) ? 'tw-communication' : ''}">
        <div class="tw-updates"><div data-reminder-panel>${reminderPanel()}</div>${notes()}</div>
        <div class="stack tw-content">${body}</div>
      </div>
    </div>`;
}
export function openTeamMessage(row) {
  if (!row) return;
  const mine = row.recipientId === user().id;
  const reply = people().some(person => person.id === row.senderId) && row.senderId !== user().id
    ? button('Reply', `data-tw-message-new="${h(row.senderId)}" data-tw-reply-patient="${h(row.patientId)}"`) : '';
  const manual = mine && !row.urgent && !row.readAt ? button('Mark read', `data-tw-message-read="${h(row.id)}"`) : '';
  const detail = `${h(personName(row.senderId))} · ${app.stamp(row.at)}`;
  app.openDialog('Message from a colleague', `<strong>${h(patient(row.patientId)?.patient.name || row.patientId)}</strong><p class="small muted">${detail}</p><p class="epi-text">${h(row.generated ? recordText(row.text) : row.text)}</p>${errorBox()}`, reply + manual, 'Messages');
  if (mine && row.urgent && !row.readAt) app.saveChange(`teamwork/messages/${row.id}/read`, {}, 'Read receipt recorded.', { keepDialog: true, errorId: 'dialog-error' });
}
function messageItem(row) {
  const mine = row.recipientId === user().id;
  const needsOpen = mine && row.urgent && !row.readAt;
  const reply = mine && !needsOpen && people().some(person => person.id === row.senderId);
  return `<article class="work-task tw-message ${mine && !row.readAt ? 'tw-unread' : ''}">
    <div class="grow">
      <div class="row wrap"><strong>${patientLink(row.patientId)}</strong>
        ${row.urgent ? badge('Urgent', 'red') : ''}
        ${escalationActive(row) ? badge(t('Escalated to {name}', { name: row.escalation.userName }), 'amber') : ''}
        ${row.readAt ? '' : badge('Unread', mine ? 'amber' : 'neutral')}
      </div>
      <div class="tw-meta row wrap"><span>${participants(row)}</span><span>${app.stamp(row.at)}</span></div>
      ${needsOpen ? '' : `<p class="epi-text">${h(row.generated ? recordText(row.text) : row.text)}</p>`}
      ${row.readAt ? `<div class="tw-meta row">${icon('check')}${h(t('Read by {name} at {time}', { name: row.readBy, time: app.stamp(row.readAt) }))}</div>` : ''}
    </div>
    ${mine ? `<div class="work-task-actions">
      ${needsOpen ? button('Read message', `data-tw-open="${h(row.id)}"`) : ''}
      ${reply ? button('Reply', `data-tw-message-new="${h(row.senderId)}" data-tw-reply-patient="${h(row.patientId)}"`) : ''}
      ${!row.urgent && !row.readAt ? markRead(`data-tw-message-read="${h(row.id)}"`) : ''}
    </div>` : ''}
  </article>`;
}

function messages() {
  const compose = addButton('New message to a colleague', 'data-tw-message-new');
  const rows = data().messages.toReversed();
  if (!rows.length) return emptyPanel('mail', 'No patient messages.', compose);
  const filter = ui().messageFilter || 'all';
  const visible = rows.filter(row => filter === 'all' || (filter === 'sent' ? row.senderId === user().id : !row.readAt && row.recipientId === user().id));
  const options = [['all', 'All messages'], ['unread', 'Unread for me'], ['sent', 'Sent']];
  return `<section class="panel tw-inbox">
    <div class="panel-header">
      <div class="segmented">${options.map(([id, label]) => `<button data-tw-filter="${id}" aria-pressed="${filter === id}">${h(t(label))}</button>`).join('')}</div>
      ${compose}
    </div>
    ${visible.map(messageItem).join('') || `<p class="empty">${h(t('No messages match this filter.'))}</p>`}
  </section>`;
}
function composeMessage(replyTo = '', replyPatient = '') {
  const recipients = people().filter(person => person.id !== user().id);
  // No preselected recipient: typing a name starts from an empty field. A reply goes to the sender about the same patient.
  app.openDialog(replyPatient ? 'Reply' : 'New message to a colleague', `<form id="tw-message-form" class="stack">${patientPicker('tw-patient', 'Patient', app.records().filter(record => !record.restricted), replyPatient || app.state.patientId)}${staffPicker('tw-recipient', 'Recipients', recipients, replyTo ? [replyTo] : null, { required: true, multiple: true, placeholder: 'Name, role, specialty or ward' })}${field('Message', '<textarea id="tw-text" maxlength="2000" rows="4" required></textarea>')}<label class="check-row"><input type="checkbox" id="tw-urgent"/>${h(t('Urgent: shown first in their My work overview'))}</label>${errorBox()}</form>`, footer('tw-message-form', 'Send'), 'Messages');
}
function handoverTask(offered) {
  const task = app.state.tasks.find(task => task.id === offered.id);
  const status = task?.status === 'done' ? 'Completed' : task?.status === 'cancelled' ? 'Cancelled' : 'open';
  const action = task?.assignedTo === user().id && task.status === 'open'
    ? task.kind === 'score' ? button('Record assessment', `data-pc-score-task="${h(task.id)}"`) : button('Complete task', `data-task-complete="${h(task.id)}"`)
    : '';
  return `<div class="row wrap tw-task"><span>${h(task?.label || offered.id)} · ${r(status)}</span>${action}</div>`;
}

function handovers() {
  const offer = ['doctor', 'resident'].includes(user().role) ? addButton('Offer ISBAR handover', 'data-tw-handover-new') : '';
  if (!data().handovers.length) return emptyPanel('clipboard', 'No duty handovers.', offer);
  const rows = data().handovers.toReversed().map(row => `<article class="panel tw-handover">
    <div class="panel-header">
      <div><h2 class="row wrap">${participants(row)} <span class="badge ${row.acceptedAt ? 'teal' : 'amber'}">${r(row.status)}</span></h2>
      <p>${h(t('Duty until {time}', { time: app.stamp(row.endAt) }))}</p></div>
      ${row.acceptedAt ? `<span class="tw-meta">${h(t('Accepted by {name} at {time}', { name: row.acceptedBy, time: app.stamp(row.acceptedAt) }))}</span>` : ''}
    </div>
    <div class="tw-patients">${row.items.map(item => `<section>
      <h3>${patientLink(item.patientId)}</h3>
      <dl class="source-details">${handoverFields.map(key => `<dt>${h(t(key[0].toUpperCase() + key.slice(1)))}</dt><dd class="epi-text">${h(item[key])}</dd>`).join('')}</dl>
      ${item.tasks.map(handoverTask).join('')}
    </section>`).join('')}</div>
    ${row.status === 'Offered' && row.recipientId === user().id ? `<div class="panel-header">${button('Accept duty handover', `data-tw-handover-accept="${h(row.id)}"`)}</div>` : ''}
  </article>`).join('');
  return (offer ? `<div class="tw-actions">${offer}</div>` : '') + rows;
}
const handoverFields = ['identification', 'situation', 'background', 'assessment', 'recommendation'];
function patientHandover(record, index) {
  const latest = (record.vitals || []).filter(row => row.status !== 'Entered in error').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1);
  const main = (record.diagnoses || []).find(row => row.kind === 'Main' && row.status !== 'Entered in error');
  const defaults = { identification: `${record.patient.name} · ${record.patient.personalCode || record.patient.id}`, situation: main?.code || record.patient.admissionReason || '-', background: record.patient.conditions?.join('; ') || '-', assessment: latest ? [warningText(latest.values, record.patient, latest.time), vitalSummary(latest.values)].filter(Boolean).join(' · ') : '-', recommendation: '' };
  const tasks = app.state.tasks.filter(task => task.patientId === record.patient.id && task.assignedTo === user().id && task.status === 'open' && !task.careTransitionId && ['review', 'consultation', 'deterioration', 'score'].includes(task.kind));
  return `<fieldset data-tw-handover-patient="${h(record.patient.id)}"><legend>${h(record.patient.name)}</legend>${handoverFields.map(key => field(key[0].toUpperCase() + key.slice(1), `<textarea data-isbar="${key}" rows="2" maxlength="1000" required>${h(defaults[key])}</textarea>`)).join('')}<div class="choice-list">${tasks.map(task => `<label><input type="checkbox" data-handover-task="${h(task.id)}" checked/>${h(task.label)} · ${app.stamp(task.dueAt)}</label>`).join('')}</div></fieldset>`;
}
function composeHandover() {
  const records = app.records().filter(record => !record.restricted && record.patient.location.setting === 'Inpatient');
  const recipients = people().filter(person => ['doctor', 'resident'].includes(person.role) && person.id !== user().id);
  app.openDialog('Offer ISBAR handover', `<form id="tw-handover-form" class="stack">${staffPicker('tw-recipient', 'Recipient', recipients, recipients[0]?.id, { required: true })}${app.timeField('tw-end', 'Duty ends', new Date(Date.parse(getDemoNow()) + 12 * 3600000).toISOString())}<label class="field">${h(t('Include patients'))}<span class="select-wrap"><select data-searchable id="tw-handover-select" multiple size="5" required>${records.map(record => `<option value="${h(record.patient.id)}" ${record.patient.id === app.state.patientId || records.length === 1 ? 'selected' : ''}>${h(patientLabel(record.patient))}</option>`).join('')}</select></span></label>${button('Prepare selected patients', 'type="button" data-tw-handover-prepare')}<div id="tw-isbar"></div>${errorBox()}</form>`, footer('tw-handover-form', 'Offer handover'), 'Medical duty handover');
}
function prepareHandover() {
  const box = app.dialog.querySelector('#tw-isbar'), previous = new Map([...box.children].map(node => [node.dataset.twHandoverPatient, node]));
  const nodes = [...app.dialog.querySelector('#tw-handover-select').selectedOptions].map(option => {
    if (previous.has(option.value)) return previous.get(option.value);
    const template = document.createElement('template'); template.innerHTML = patientHandover(patient(option.value)); return template.content.firstElementChild;
  });
  box.replaceChildren(...nodes); box.dataset.prepared = 'true';
}
function filters(extra = '') {
  const view = ui();
  const department = searchableSelect('tw-unit', 'Department', departments.filter(unit => !unit.emergency).map(unit => [unit.id, r(unit.label)]), view.unitId);
  const calendar = view.tab === 'stock' ? '' : calendarNavigation({ prefix: 'staff-calendar', date: `${view.month}-01`, range: 'month', ranges: [], dateId: 'tw-calendar-day' });
  return `<div class="row wrap tw-filters">${field('Department', department)}${calendar}${extra}</div>`;
}
const showHolidays = () => user().preferences?.showHolidays !== false;

function rosterCalendar(members, own, month) {
  const warnings = restWarnings(own), today = tallinnDate(getDemoNow());
  const days = calendarDays(`${month}-01`, 'month').map(date => {
    const weekday = new Date(date).getUTCDay(), holiday = showHolidays() && holidayOn(date);
    const label = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekday];
    const style = date === today ? 'tw-today' : holiday || !weekday || weekday === 6 ? 'tw-weekend' : '';
    return { date, label, style, holiday };
  });
  const shifts = Map.groupBy(own, row => `${row.userId}/${tallinnDate(row.start)}`);
  const absences = Map.groupBy(data().absences.map(row => ({
    userId: row.userId, first: tallinnDate(row.start), last: tallinnDate(new Date(Date.parse(row.end) - 1).toISOString())
  })), row => row.userId);
  const cell = (person, { date, style }) => {
    const booked = shifts.get(`${person.id}/${date}`) || [];
    const absent = absences.get(person.id)?.some(row => date >= row.first && date <= row.last);
    return `<td class="${style}">${booked.map(row => `
      <button class="text-button" data-tw-shift="${h(row.id)}" data-status="${h(row.status)}">${app.time(row.start)}–<wbr>${app.time(row.end)}${row.status === 'Draft' ? ' *' : ''}</button>
      ${warnings.has(row.id) ? `<small>${h(t('Rest below 11 hours (demo flag)'))}</small>` : ''}`).join('')}
      ${absent ? badge('Absent', 'amber') : ''}</td>`;
  };
  return `<div class="table-scroll tw-calendar"><table>
    <caption>${h(t('Published staff calendar; draft changes are shown to managers.'))}</caption>
    <thead><tr><th scope="col">${h(t('Staff member'))}</th>${days.map(({ date, label, holiday, style }) =>
      `<th scope="col" class="${style}" title="${h(holiday ? recordText(holiday) : date)}"><span>${h(t(label))}</span>${date.slice(-2)}${holiday ? ' ★' : ''}</th>`).join('')}</tr></thead>
    <tbody>${members.map(person => `<tr><th scope="row">${h(person.name)}</th>${days.map(day => cell(person, day)).join('')}</tr>`).join('')}</tbody>
  </table></div>`;
}
function roster() {
  if (ui().coverage) return coverageView(app);
  const view = ui(), own = data().shifts.filter(row => row.unitId === view.unitId && monthOf(row) === view.month), unit = departments.find(unit => unit.id === view.unitId), manager = managesRoster(user(), view.unitId);
  const members = people().filter(person => own.some(row => row.userId === person.id) || unit.wards.some(ward => ward.id === person.wardId));
  const calendar = rosterCalendar(members, own, view.month);
  const events = data().events.filter(row => row.unitId === view.unitId && monthOf(row) === view.month).map(row => `
    <article class="tw-event"><strong>${h(row.label)}</strong><div class="tw-meta row">${icon('clock')}${app.stamp(row.start)} – ${app.time(row.end)}</div>
      <p class="small">${row.participantIds.map(id => h(personName(id))).join(', ')}</p></article>`).join('');
  const swaps = data().swaps.filter(row => row.unitId === view.unitId).map(row => { const shift = data().shifts.find(shift => shift.id === row.shiftId), candidates = shift ? replacements(shift, rowsOf(), people()) : []; return `<article class="work-task"><div>${h(personName(row.userId))} · ${shift ? app.stamp(shift.start) : ''} · ${r(row.status)}${row.replacementId ? ` → ${h(personName(row.replacementId))}` : ''}</div>${['Requested', 'Proposed'].includes(row.status) && (row.userId === user().id || manager) ? `${staffPicker('tw-replacement-' + row.id, 'Choose replacement', candidates, null)}${button('Request substitution', `data-tw-swap-propose="${h(row.id)}"`)}` : ''}${row.status === 'Proposed' && row.replacementId === user().id ? button('Accept substitution', `data-tw-swap-accept="${h(row.id)}"`) : ''}</article>`; }).join('');
  const controls = button('Consultation coverage', 'data-coverage-view="coverage"')
    + (manager ? addButton('Add shift', 'data-tw-shift-new') + button('Publish schedule', 'data-tw-publish') + addButton('Department event', 'data-tw-event-new') : '')
    + button('Report absence', 'data-tw-absence-new');
  return filters(`<label class="check-row"><input id="tw-holidays" type="checkbox" ${showHolidays() ? 'checked' : ''}/><span>${h(t('Show public holidays'))}</span></label>`)
    + panel('Staff schedule', calendar, controls)
    + `<div class="tw-pair">${panel('Department events', events || `<p class="empty">${h(t('No department events.'))}</p>`)}
       ${panel('Duty substitutions', swaps || `<p class="empty">${h(t('No duty substitutions.'))}</p>`)}</div>`;
}
function shiftDialog(id = '') {
  const row = data().shifts.find(row => row.id === id), editable = managesRoster(user(), row?.unitId || ui().unitId), start = row?.start || new Date(Date.parse(getDemoNow()) + 86400000).toISOString(), end = row?.end || new Date(Date.parse(start) + 8 * 3600000).toISOString();
  app.openDialog('Staff shift', `<form id="tw-shift-form" class="stack" data-id="${h(id)}">${staffPicker('tw-user', 'Staff member', people(), row?.userId || user().id, { required: true })}${app.timeField('tw-start', 'Start', start)}${app.timeField('tw-end', 'End', end)}${field('Required role', select('tw-role', 'Required role', ['doctor', 'resident', 'nurse', 'physiotherapist', 'pharmacist'].map(role => [role, h(t(roleLabels[role]))]), row?.requiredRole || 'doctor'))}${field('Required specialty (optional)', input('tw-specialty', row?.specialty || '', 'maxlength="80"'))}${field('Note', input('tw-note', row?.note || '', 'maxlength="500"'))}${errorBox()}</form>${row && (editable || row.userId === user().id) ? `<form id="tw-actual-form" data-id="${h(id)}" class="stack">${field('Actual worked hours', `<input id="tw-actual" ${decimalInput} value="${h(decimalText(row.actualHours))}"/>`)}${field('Attendance note', input('tw-actual-note', '', 'maxlength="500"'))}<button class="secondary-button" type="submit">${h(t('Save actual hours'))}</button></form>` : ''}`, editable ? footer('tw-shift-form', 'Save draft') : undefined, 'Staff schedule');
  if (!editable) for (const control of app.dialog.querySelectorAll('#tw-shift-form input, #tw-shift-form select, #tw-shift-form [data-staff-choice]')) control.disabled = true;
}
function absenceDialog() { app.openDialog('Report absence', `<form id="tw-absence-form" class="stack">${staffPicker('tw-user', 'Staff member', people().filter(person => managesRoster(user(), ui().unitId) || person.id === user().id), user().id, { required: true })}${app.timeField('tw-start', 'Start', new Date(Date.parse(getDemoNow()) + 86400000).toISOString())}${app.timeField('tw-end', 'End', new Date(Date.parse(getDemoNow()) + 2 * 86400000).toISOString())}${field('Absence reason', '<input id="tw-reason" maxlength="500" required value=""/>')}${errorBox()}</form>`, footer('tw-absence-form', 'Report absence'), 'Staff schedule'); }
function eventDialog() { app.openDialog('Department event', `<form id="tw-event-form" class="stack">${field('Event', '<input id="tw-label" maxlength="120" required/>')}${app.timeField('tw-start', 'Start', getDemoNow())}${app.timeField('tw-end', 'End', new Date(Date.parse(getDemoNow()) + 3600000).toISOString())}<div class="choice-list">${people().map(person => `<label><input name="tw-participant" type="checkbox" value="${h(person.id)}"/>${h(person.name)}</label>`).join('')}</div>${errorBox()}</form>`, footer('tw-event-form', 'Publish event'), 'Staff schedule'); }
function report() {
  const rows = staffReport(data().shifts, ui().unitId, ui().month), headers = ['Staff member', 'Planned hours', 'Actual hours', 'Overtime hours', 'Missing attendance entries'];
  const download = button('Export CSV', 'data-tw-export');
  if (!rows.length) return filters() + emptyPanel('chart', 'No shifts for this month.', download);
  const table = `<div class="table-scroll"><table class="tw-report">
    <thead><tr>${headers.map(label => `<th scope="col">${h(t(label))}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr><td>${h(personName(row.userId))}</td>
      <td data-label="${h(t('Planned hours'))}">${h(decimalText(row.planned))}</td><td data-label="${h(t('Actual hours'))}">${h(decimalText(row.actual))}</td>
      <td data-label="${h(t('Overtime hours'))}">${h(decimalText(row.overtime))}</td><td data-label="${h(t('Missing attendance entries'))}">${row.missingActual ? `<span class="badge amber">${row.missingActual}</span>` : '0'}</td>
    </tr>`).join('')}</tbody></table></div>`;
  return filters() + panel('Staff indicator report', `<p class="small muted">${h(t('Missing attendance is shown separately; unrecorded hours are not assumed worked.'))}</p>${table}`, download);
}
const drugName = drugId => formulary.find(drug => drug.id === drugId)?.name || drugId;
const replacementText = ids => ids.length ? ` ${h(t('Replacement in stock: {list}', { list: ids.map(id => recordText(drugName(id))).join(', ') }))}` : '';
// Dose dialog: the patient's department has none of this medicine left (a warning; the dose can still be recorded).
export function stockWarning(record, drugId) {
  const out = outOfStock(record, drugId, data().stock);
  return out ? `<p class="feedback warning">${h(t('Out of department stock.'))}${replacementText(out.replacements)}</p>` : '';
}
function stock() {
  const view = ui(), rows = data().stock.filter(row => row.unitId === view.unitId), orders = data().stockOrders.filter(row => row.unitId === view.unitId);
  const ordered = drugId => orders.some(row => row.drugId === drugId && row.status === 'Requested');
  const status = row => row.quantity <= 0
    ? badge('Out of stock', 'red') + replacementText(stockReplacements(row.drugId, data().stock, row.unitId))
    : row.quantity < row.minimum ? badge('Below minimum: reorder recommended', 'amber') : badge('In stock', 'teal');
  const reorder = row => ordered(row.drugId) ? badge('Order sent') : reorderQuantity(row) ? button(t('Send order for {count}', { count: reorderQuantity(row) }), `data-tw-stock-reorder="${h(row.drugId)}"`) : '';
  const headers = ['Medicine', 'Quantity', 'Minimum stock', 'Maximum stock', 'Status', ''];
  const inventory = rows.length ? `<div class="table-scroll"><table class="tw-stock">
    <thead><tr>${headers.map(label => `<th scope="col">${label ? h(t(label)) : ''}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr>
      <td>${r(drugName(row.drugId))}</td>
      <td data-label="${h(t('Quantity'))}"><strong>${row.quantity}</strong>${row.countedBy ? `<div class="tw-meta">${h(row.countedBy)} · ${app.stamp(row.countedAt)}</div>` : ''}</td>
      <td data-label="${h(t('Minimum stock'))}">${row.minimum}</td><td data-label="${h(t('Maximum stock'))}">${row.maximum ?? '–'}</td><td>${status(row)}</td>
      <td><div class="tw-actions">${button('Count stock', `data-tw-stock-count="${h(row.drugId)}"`)}${reorder(row)}</div></td>
    </tr>`).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No stock counts for this department.'))}</p>`;
  const requests = orders.map(row => `<article class="row wrap tw-order">
    <strong>${r(drugName(row.drugId))} × ${row.quantity}</strong>
    <span class="badge ${row.status === 'Requested' ? 'amber' : 'teal'}">${r(row.status)}</span>
    ${row.status === 'Requested' && user().role === 'pharmacist' ? button('Confirm supply', `data-tw-stock-receive="${h(row.id)}"`) : ''}
  </article>`).join('');
  return filters() + panel('Department stock (demo)', `<p class="small muted">${h(t('Counted demo inventory; pharmacy orders stay local.'))}</p>${inventory}${requests}`,
    button('Count medicine', 'data-tw-stock-count=""') + addButton('Order medicine for department', 'data-tw-stock-new'));
}
function stockCountDialog(drugId) {
  const row = data().stock.find(item => item.unitId === ui().unitId && item.drugId === drugId);
  app.openDialog('Count medicine', `<form id="tw-count-form" class="stack">${field('Medicine', searchableSelect('tw-drug', 'Medicine', formulary.map(drug => [drug.id, r(drug.name)]), drugId || formulary[0].id))}${field('Quantity', input('tw-quantity', row?.quantity ?? '', 'type="number" min="0" max="100000" required'))}${field('Minimum stock', input('tw-minimum', row?.minimum ?? '', 'type="number" min="0" max="100000" required'))}${field('Maximum stock', input('tw-maximum', row?.maximum ?? '', 'type="number" min="0" max="100000"'))}${errorBox()}</form>`, footer('tw-count-form', 'Save'), 'Department stock (demo)');
}
function stockDialog() { app.openDialog('Order medicine for department', `<form id="tw-stock-form" class="stack">${field('Medicine', searchableSelect('tw-drug', 'Medicine', formulary.map(drug => [drug.id, r(drug.name)]), 'amlodipine'))}${field('Quantity', input('tw-quantity', 60, 'type="number" min="1" max="10000" required'))}${field('Note', input('tw-note', '', 'maxlength="500"'))}${errorBox()}</form>`, footer('tw-stock-form', 'Place order'), 'Department stock (demo)'); }
function exportReport() { const rows = staffReport(data().shifts, ui().unitId, ui().month), cells = row => row.map(value => `"${String(value).replace(/^[=+\-@\t\r\n]/, "'$&").replaceAll('"', '""')}"`).join(';'), csv = '\ufeff' + [cells(['Staff ID', 'Staff member', 'Department', 'Month', 'Planned hours', 'Actual hours', 'Overtime hours', 'Missing attendance']), ...rows.map(row => cells([row.userId, personName(row.userId), ui().unitId, ui().month, row.planned, row.actual, row.overtime, row.missingActual]))].join('\r\n'), url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), link = document.createElement('a'); link.href = url; link.download = `staff-${ui().unitId}-${ui().month}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
export function installTeamwork(context) {
  app = context;
  installCoverage(app);
  installConsultantRoster(app);
  const save = (route, body, message) => app.saveChange(route, body, message, { errorId: 'dialog-error' });
  document.addEventListener('click', event => {
    const more = event.target.closest('[data-tw-more]');
    if (more) {
      ui().moreNotices = !ui().moreNotices;
      more.setAttribute('aria-expanded', String(ui().moreNotices));
      app.root.querySelector('#tw-older').hidden = !ui().moreNotices;
      return;
    }
    if (handleCalendarNavigation(event, 'staff-calendar', ({ date }) => { ui().month = date.slice(0, 7); app.render(); })) return;
    const target = event.target.closest('[data-tw-open], [data-tw-filter], [data-tw-tab], [data-tw-notice], [data-tw-message-new], [data-tw-message-read], [data-tw-handover-new], [data-tw-handover-prepare], [data-tw-handover-accept], [data-tw-shift-new], [data-tw-shift], [data-tw-publish], [data-tw-absence-new], [data-tw-event-new], [data-tw-swap-propose], [data-tw-swap-accept], [data-tw-export], [data-tw-stock-new], [data-tw-stock-receive], [data-tw-stock-count], [data-tw-stock-reorder]'); if (!target) return;
    const d = target.dataset;
    if (d.twFilter) {
      ui().messageFilter = d.twFilter;
      app.render();
      app.root.querySelector('[data-tw-filter][aria-pressed="true"]')?.focus({ preventScroll: true });
      return;
    }
    if (d.twTab) { ui().messageFilter = 'all'; ui().coverage = false; if (ui().unitId === 'emergency') ui().unitId = 'medicine'; ui().tab = d.twTab; return app.render(); }
    if (d.twMessageNew !== undefined) return composeMessage(d.twMessageNew, d.twReplyPatient || '');
    if (d.twOpen) return openTeamMessage(data().messages.find(row => row.id === d.twOpen));
    if (d.twMessageRead) return save(`teamwork/messages/${d.twMessageRead}/read`, {}, 'Read receipt recorded.');
    if (d.twNotice) return save(`teamwork/notices/${d.twNotice}/read`, {}, 'Notification marked read.');
    if (d.twHandoverNew !== undefined) return composeHandover();
    if (d.twHandoverPrepare !== undefined) return prepareHandover();
    if (d.twHandoverAccept) { const row = data().handovers.find(row => row.id === d.twHandoverAccept); return save(`teamwork/handovers/${row.id}/accept`, { expectedVersion: row.version }, 'Medical duty handover accepted.'); }
    if (d.twShiftNew !== undefined) return shiftDialog();
    if (d.twShift) return shiftDialog(d.twShift);
    if (d.twAbsenceNew !== undefined) return absenceDialog();
    if (d.twEventNew !== undefined) return eventDialog();
    if (d.twExport !== undefined) return exportReport();
    if (d.twStockNew !== undefined) return stockDialog();
    if (d.twStockCount !== undefined) return stockCountDialog(d.twStockCount);
    if (d.twStockReorder) { const row = data().stock.find(item => item.unitId === ui().unitId && item.drugId === d.twStockReorder); return save('teamwork/stock/orders', { unitId: row.unitId, drugId: row.drugId, quantity: reorderQuantity(row), note: 'Below minimum' }, 'Department medicine ordered.'); }
    if (d.twStockReceive) { const row = data().stockOrders.find(row => row.id === d.twStockReceive); return save(`teamwork/stock/orders/${row.id}/receive`, { expectedVersion: row.version }, 'Department stock received.'); }
    if (d.twPublish !== undefined) return save('teamwork/roster/publish', { unitId: ui().unitId, month: ui().month, items: data().shifts.filter(row => row.unitId === ui().unitId && monthOf(row) === ui().month && row.status === 'Draft').map(row => ({ id: row.id, expectedVersion: row.version })) }, 'Staff schedule published.');
    const swapId = d.twSwapPropose || d.twSwapAccept;
    if (swapId) { const row = data().swaps.find(row => row.id === swapId); return save(`teamwork/swaps/${row.id}/${d.twSwapPropose ? 'propose' : 'accept'}`, { expectedVersion: row.version, ...(d.twSwapPropose ? { replacementId: staffPickerValues(document, 'tw-replacement-' + row.id)[0] || '' } : {}) }, d.twSwapPropose ? 'Duty substitution requested.' : 'Duty substitution accepted.'); }
  });
  document.addEventListener('change', event => {
    if (handleCalendarNavigation(event, 'staff-calendar', ({ date }) => { ui().month = date.slice(0, 7); app.render(); })) return;
    if (event.target.id === 'tw-drug' && event.target.form?.id === 'tw-count-form') {
      const row = data().stock.find(item => item.unitId === ui().unitId && item.drugId === event.target.value);
      for (const [id, key] of [['tw-quantity', 'quantity'], ['tw-minimum', 'minimum'], ['tw-maximum', 'maximum']]) event.target.form.querySelector('#' + id).value = row?.[key] ?? '';
    }
    if (event.target.id === 'tw-handover-select' && app.dialog.querySelector('#tw-isbar').dataset.prepared) prepareHandover();
    if (event.target.id === 'tw-unit') { ui().unitId = event.target.value; app.render(); } if (event.target.id === 'tw-holidays') app.savePreferences({ showHolidays: event.target.checked }); });
  document.addEventListener('submit', event => {
    const form = event.target; if (!form.id.startsWith('tw-')) return; event.preventDefault(); const value = id => app.dialog.querySelector('#' + id).value;
    if (form.id === 'tw-message-form') return save('teamwork/messages', { patientId: value('tw-patient'), recipientIds: staffPickerValues(app.dialog, 'tw-recipient'), text: value('tw-text'), urgent: app.dialog.querySelector('#tw-urgent').checked }, 'Patient message sent.');
    if (form.id === 'tw-handover-form') { const items = [...form.querySelectorAll('[data-tw-handover-patient]')].map(box => ({ patientId: box.dataset.twHandoverPatient, ...Object.fromEntries(handoverFields.map(key => [key, box.querySelector(`[data-isbar="${key}"]`).value])), tasks: [...box.querySelectorAll('[data-handover-task]:checked')].map(input => ({ id: input.dataset.handoverTask, expectedVersion: app.state.tasks.find(task => task.id === input.dataset.handoverTask).version })) })); return save('teamwork/handovers', { recipientId: value('tw-recipient'), endAt: app.readInputTime('#tw-end'), items }, 'Medical duty handover offered.'); }
    if (form.id === 'tw-shift-form') { const row = data().shifts.find(row => row.id === form.dataset.id); return save('teamwork/roster', { ...(row ? { id: row.id, expectedVersion: row.version } : {}), unitId: row?.unitId || ui().unitId, userId: value('tw-user'), start: app.readInputTime('#tw-start'), end: app.readInputTime('#tw-end'), requiredRole: value('tw-role'), specialty: value('tw-specialty'), note: value('tw-note') }, 'Staff shift draft saved.'); }
    if (form.id === 'tw-actual-form') { const row = data().shifts.find(row => row.id === form.dataset.id); return save(`teamwork/roster/${row.id}/actual`, { expectedVersion: row.version, hours: decimal(value('tw-actual')), note: value('tw-actual-note') }, 'Actual worked hours saved.'); }
    if (form.id === 'tw-absence-form') return save('teamwork/absences', { unitId: ui().unitId, userId: value('tw-user'), start: app.readInputTime('#tw-start'), end: app.readInputTime('#tw-end'), reason: value('tw-reason') }, 'Absence reported.');
    if (form.id === 'tw-event-form') return save('teamwork/events', { unitId: ui().unitId, label: value('tw-label'), start: app.readInputTime('#tw-start'), end: app.readInputTime('#tw-end'), participantIds: [...form.querySelectorAll('[name="tw-participant"]:checked')].map(input => input.value) }, 'Department event published.');
    if (form.id === 'tw-count-form') { const row = data().stock.find(item => item.unitId === ui().unitId && item.drugId === value('tw-drug')); return save('teamwork/stock', { unitId: ui().unitId, drugId: value('tw-drug'), quantity: Number(value('tw-quantity')), minimum: Number(value('tw-minimum')), maximum: value('tw-maximum') === '' ? null : Number(value('tw-maximum')), expectedVersion: row?.version ?? 0 }, 'Stock count saved.'); }
    if (form.id === 'tw-stock-form') return save('teamwork/stock/orders', { unitId: ui().unitId, drugId: value('tw-drug'), quantity: Number(value('tw-quantity')), note: value('tw-note') }, 'Department medicine ordered.');
  });
}
