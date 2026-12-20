import { studyGrid, installStudyGrid, paintStudyGrid } from './study-grid.js';
import { t, localeTag, recordText } from './i18n.js';
import { getDemoNow, tallinnDate, tallinnMinute, tallinnTimeToISO, addDays } from './model.js';
import { dateInputPattern, formatDateTimeInput, parseDateTimeInput } from './date-input.js';
import { procedureMedication } from './procedure-medication.js';
import { isAdmin, canPrescribe } from './care-teams.js';
import { procedureQuestion, reportedMedicine, reportedDoseTime, isProcedure, studiesOf, bookOf, imagingStudyOf, machinesOf, machineOf, openSlotById, studyHoursRows, studyHoursVersion, prerequisites, freeTimes, studyResource, studyOrders, performsStudy, configuresStudies } from './orders.js';
import { addButton, inputValue, h, r, field, select, searchableSelect, input, footer, errorBox, actionMenu, showError, decimal, decimalText, decimalInput } from './views.js';
import { appointmentTimeFields, calendarNavigation, handleCalendarNavigation, schedulingTimetable, handleAppointmentTimeClick, syncAppointmentTime } from './scheduling.js';

const today = () => tallinnDate(getDemoNow());
const time = at => new Intl.DateTimeFormat(localeTag(), { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));

export function availableStudyDates(study, book, exceptId = null, machineId = null) {
  const first = today(), last = addDays(first, 90);
  return [...new Set(book.slots.filter(slot => (study.kind === 'imaging' || study.id.startsWith('tk-') || (study.roomId && slot.roomId === study.roomId) || slot.studyId === study.id) && slot.status === 'Open' && slot.date >= first && slot.date <= last).map(slot => slot.date))].sort()
    .map(day => ({ day, times: freeTimes(study, day, book, exceptId, machineId) })).filter(entry => entry.times.length);
}

const machineLabel = machine => `${r(machine.label)}${machine.fieldStrength && !machine.label.includes(machine.fieldStrength) ? ` · ${h(machine.fieldStrength)}` : ''}`;
const machineSelect = (study, config, id, selected) => {
  const machines = machinesOf(config, study);
  return field('Machine', searchableSelect(id, 'Machine', machines.length ? machines.map(machine => [machine.id, machineLabel(machine)]) : [['', h(t('No compatible machines configured.'))]], selected, machines.length ? 'required' : 'disabled'));
};

// Used by service and imaging composers as well as the performing unit's assignment dialog.
export function studyTimeFields(study, book, { prefix = 'study', day, at = null, exceptId = null, allowUntimed = true, machineId = null } = {}) {
  const machine = study.kind === 'imaging' ? machineOf(book.config, study, machineId) || machineOf(book.config, study) : null;
  const machineField = study.kind === 'imaging' ? `<div class="study-machine-field">${machineSelect(study, book.config, `${prefix}-machine`, machine?.id)}</div>` : '';
  const available = availableStudyDates(study, book, exceptId, machine?.id);
  day ||= at && tallinnDate(at) >= today() && tallinnDate(at) <= addDays(today(), 90) ? tallinnDate(at) : available[0]?.day || today();
  const times = available.find(entry => entry.day === day)?.times || [];
  const selected = times.includes(at) ? at : at === '' && allowUntimed ? '' : times[0] || '';
  const resource = studyResource(study, book.config, machine?.id), resourceLabel = machine ? `${recordText(machine.label)}${machine.fieldStrength && !machine.label.includes(machine.fieldStrength) ? ` · ${machine.fieldStrength}` : ''}` : recordText(resource?.label || study.label || 'Calendar');
  const endAt = (at, minutes = study.minutes) => Number.isFinite(minutes) && minutes > 0 ? new Date(Date.parse(at) + minutes * 60000).toISOString() : at;
  const choices = times.map(at => ({ value: at, at, end: endAt(at), label: `${time(at)}–${time(endAt(at))}`, resourceLabel }));
  const timeGrid = studyGrid({ prefix, day, study, book, machineId: machine?.id, exceptId, choices, selected });
  return machineField + appointmentTimeFields({ prefix, day, choices, timeGrid, selected, min: today(), max: addDays(today(), 90), availableDates: available.map(entry => entry.day), allowUntimed, className: 'study-time-fields', emptyMessage: available.length ? 'No free times on this day.' : 'No free times in the next 90 days.' });
}
export const readStudyTime = (container, prefix = 'study') => container.querySelector(`#${prefix}-time`)?.value || null;
export const readStudyMachine = (container, prefix = 'study') => container.querySelector(`#${prefix}-machine`)?.value || null;

function medicationSummary(info, stamp = value => tallinnMinute(value).replace('T', ' ')) {
  if (!info) return '';
  const medicines = [...info.current.map(item => r(item.name) + ' (' + r(item.status) + ')'),
    ...info.home.map(item => r(item.name) + ' (' + h(t('Home medication')) + ')')];
  const actions = { given: 'Last recorded dose', started: 'Infusion started', bag: 'Bag changed', stopped: 'Infusion stopped' };
  const lines = info.doses.map(item => h(t(actions[item.action])) + ' · ' + r(item.name) + ' · <strong>' + h(stamp(item.time)) + '</strong>');
  if (!lines.length) lines.push(h(t('No administration time in the medication chart.')));
  if (medicines.length) lines.unshift(h(t('Medication list')) + ' · ' + medicines.join(', '));
  return '<div class="small study-medication-summary">' + lines.join('<br>') + '</div>';
}

// Keep the order answer separate from the current chart, which can change after booking.
export function studyAnswerRows(order, record, stamp, number) {
  const rows = Object.entries(order.fields || {}).map(([label, answer]) => {
    if (isProcedure(order) && label === reportedDoseTime) return [label, h(stamp(tallinnTimeToISO(answer)))];
    return [label, h(typeof answer === 'boolean' ? t(answer ? 'Yes' : 'No') : typeof answer === 'number' ? number(answer) : answer)];
  });
  if (isProcedure(order) && record?.patient?.id === order.patientId) {
    const summary = medicationSummary(procedureMedication(record), stamp);
    if (summary) rows.push(['Anticoagulants and antiplatelets', summary]);
  }
  return rows;
}

export function prerequisiteFields(study, config, values = {}, prefix = 'study', record = null) {
  return prerequisites(config, study).map((definition, index) => {
    const attributes = `data-study-prefix="${h(prefix)}" data-study-question="${index}" ${definition.required === 'Yes' ? 'required' : ''}`;
    const screen = definition.id === 'procedure-antithrombotic';
    const info = screen && procedureMedication(record);
    const current = values[definition.label] ?? (info && (info.current.length || info.home.length) ? true : undefined);
    if (definition.id === 'procedure-medicine') return '';
    if (definition.id === 'procedure-dose-at') {
      const medicine = input(`${prefix}-medicine`, reportedMedicine, values[reportedMedicine], `data-study-prefix="${h(prefix)}" data-study-question="${index - 1}" maxlength="200"`);
      const when = input(`${prefix}-dose-at`, reportedDoseTime, formatDateTimeInput(current), `${attributes} type="text" data-calendar-datetime placeholder="${dateInputPattern()} hh:mm" spellcheck="false"`);
      return `<details class="study-reported-dose" ${values[reportedMedicine] || current ? 'open' : ''}><summary>${h(t('Patient-reported last dose (optional)'))}</summary><div class="field-grid">${field(reportedMedicine, medicine)}${field(reportedDoseTime, when)}</div></details>`;
    }
    if (definition.type === 'Yes/No') {
      const selected = typeof current === 'boolean' ? String(current) : '';
      const answers = [['true', 'Yes'], ['false', 'No'], ...(definition.required === 'Yes' ? [] : [['', 'Not answered']])];
      return `<fieldset class="study-boolean-field${screen ? ' study-medication-check' : ''}"><legend>${h(t(definition.label))}</legend><div class="study-boolean-choices">${answers.map(([value, label]) => `<label class="check-row"><input type="radio" name="${h(prefix)}-question-${index}" value="${value}" ${attributes} ${value === selected ? 'checked' : ''}/>${h(t(label))}</label>`).join('')}</div>${screen ? medicationSummary(info, app?.stamp) : ''}</fieldset>`;
    }
    if (definition.type === 'Number') return field(definition.label, input(`${prefix}-question-${index}`, definition.label, typeof current === 'number' ? decimalText(current) : current ?? '', `${attributes} ${decimalInput}`));
    return field(definition.label, input(`${prefix}-question-${index}`, definition.label, current ?? '', `${attributes} maxlength="200"`));
  }).join('');
}
export function readPrerequisites(container, study, config, prefix = 'study') {
  const definitions = prerequisites(config, study);
  const answers = Object.fromEntries(definitions.flatMap((definition, index) => {
    const element = container.querySelector(`[data-study-prefix="${prefix}"][data-study-question="${index}"]${definition.type === 'Yes/No' ? ':checked' : ''}`);
    const raw = element?.value.trim() ?? '';
    const value = definition.type === 'Time' ? parseDateTimeInput(raw) ?? raw : raw;
    return value === '' ? [] : [[definition.label, definition.type === 'Yes/No' ? value === 'true' : definition.type === 'Number' ? decimal(value) : value]];
  }));
  if (definitions.some(item => item.id === 'procedure-antithrombotic') && answers[procedureQuestion] !== true) {
    delete answers[reportedMedicine];
    delete answers[reportedDoseTime];
  }
  return answers;
}

let app;
const state = () => app.state;
const book = () => bookOf(state());
const ownStudies = () => state().orderConfig ? studiesOf(state().orderConfig).filter(study => performsStudy(state().currentUser, state().role, study)) : [];
const view = () => state().studyCalendar ||= { studyId: '', machineId: '', day: today() };
const selectedStudy = () => ownStudies().find(study => study.id === view().studyId) || ownStudies()[0];
const selectedMachine = (study, current = book()) => study.kind === 'imaging' ? machineOf(current.config, study, view().machineId) || machineOf(current.config, study) : null;
const patientOf = order => app.records().find(record => record.patient.id === order.patientId)?.patient;
const orderKey = entry => `${entry.kind}|${entry.id}`;
const statusOf = entry => entry.kind === 'imaging'
  ? state().staffUpdates.find(update => update.role === 'radiology' && update.patientId === entry.order.patientId && update.id === `event:${entry.order.patientId}:imaging-${entry.id}`)?.status || 'Scheduled'
  : entry.order.status;

export const studySchedulingButton = () => app && ownStudies().length ? `<button class="text-button" data-study-open>${h(t('Study scheduling'))}</button>` : '';
export function machineCalendarRows(booked, available) {
  const rows = [];
  for (const at of [...available].sort()) {
    const previous = rows.at(-1);
    if (previous && Date.parse(at) - Date.parse(previous.to) === 5 * 60000) { previous.to = at; previous.count++; }
    else rows.push({ at, to: at, count: 1 });
  }
  for (const entry of booked) {
    const minutes = entry.order.minutes ?? entry.minutes;
    rows.push({ at: entry.at, to: Number.isFinite(minutes) && minutes > 0 ? new Date(Date.parse(entry.at) + minutes * 60000).toISOString() : entry.at, entry });
  }
  return rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || Number(Boolean(b.entry)) - Number(Boolean(a.entry)));
}
function settings() {
  const config = state().orderConfig, user = state().currentUser;
  return ['imaging', 'machines', 'rooms', 'services', 'fields'].filter(key => isAdmin(user) || configuresStudies(user, state().role, key, config)).map(key => `<button class="text-button" data-adm-edit="order-${key}">${h(t({ imaging: 'Imaging studies', machines: 'Imaging machines', rooms: 'Procedure rooms', services: 'Service orders', fields: 'Order form fields' }[key]))}</button>`).join('');
}

export function renderStudyScheduling() {
  const study = selectedStudy();
  if (!study) return `<p class="empty">${h(t('No studies available for your role.'))}</p>`;
  view().studyId = study.id;
  const day = view().day, current = book(), machine = selectedMachine(study, current);
  view().machineId = machine?.id || '';
  const resource = studyResource(study, current.config, machine?.id);
  const entries = study.roomId ? ownStudies().filter(row => row.roomId === study.roomId).flatMap(row => studyOrders(row, current).map(entry => ({ ...entry, minutes: row.minutes }))) : studyOrders(study, current, machine?.id);
  const waiting = entries.filter(entry => !entry.at).toSorted((a, b) => Number(b.order.priority !== 'Routine') - Number(a.order.priority !== 'Routine') || Date.parse(a.order.createdAt) - Date.parse(b.order.createdAt));
  const booked = entries.filter(entry => entry.at && tallinnDate(entry.at) === day);
  const available = new Set(freeTimes(study, day, current, null, machine?.id));
  const dayRows = studyHoursRows(current.slots, { date: day, machineId: machine?.id, roomId: study.roomId, studyId: study.id });
  const hours = dayRows.filter(slot => slot.status === 'Open');
  const blocks = dayRows.filter(slot => slot.status === 'Blocked');
  const studyHours = resource ? current.slots.filter(slot => !slot.machineId && slot.studyId === study.id && slot.date === day) : [];
  const assign = entry => entry.kind === 'imaging' && statusOf(entry) !== 'Scheduled' ? '' : `<button class="text-button" data-study-assign="${h(orderKey(entry))}">${entry.at ? app.icon('edit') : ''}${h(t(entry.at ? 'Change time' : 'Assign time'))}</button>`;
  const booking = entry => `<div class="study-booking"><strong>${h(patientOf(entry.order)?.name || entry.order.patientId)}</strong>${entry.kind === 'imaging' && !entry.order.machineId ? `<span class="badge neutral">${h(t('Machine not recorded'))}</span>` : ''}<span class="small muted">${resource ? `${r(entry.order.label)} · ` : ''}${r(entry.order.priority)} · ${r(statusOf(entry))}</span>${assign(entry)}</div>`;
  const columnId = resource?.id || study.id;
  const rows = machineCalendarRows(booked, available).map(row => ({ ...row, bookings: row.entry ? [row.entry] : [], kind: row.entry ? 'booked' : 'free' }));
  const calendar = rows.length ? schedulingTimetable({ prefix: 'study-day', columns: [{ id: columnId }], entries: rows.map(row => ({ ...row, id: `${row.kind}:${row.at}`, columnId, end: row.to })), renderColumn: () => resource ? machineLabel(resource) : r(study.label), renderEntry: row => `<div class="study-calendar-row ${row.bookings.length ? 'booked' : ''}" data-study-calendar-row="${row.bookings.length ? 'booking' : 'available'}"><time>${h(time(row.at))}${row.to !== row.at ? `–${h(time(row.to))}` : ''}</time><div>${row.bookings.length ? row.bookings.map(booking).join('') : `<span class="small muted">${h(t('Available start times'))}${row.count ? ` · ${h(t('{count} choices', { count: row.count }))}` : ''}</span>`}</div></div>` }) : '';
  return `<section class="panel study-calendar"><div class="panel-header spread"><h2>${h(t('Study calendar'))}</h2><div class="row wrap"><button class="text-button" data-study-action="open-slot">${h(t('Opening hours'))}</button>${actionMenu(settings())}</div></div>
    <div class="study-calendar-filters">${field('Study', searchableSelect('study-calendar-study', 'Study', ownStudies().map(item => [item.id, `${r(item.unit)} · ${r(item.label)}`]), study.id))}${study.kind === 'imaging' ? machineSelect(study, current.config, 'study-calendar-machine', machine?.id) : ''}${calendarNavigation({ prefix: 'study-calendar', date: day, ranges: [], today: today(), min: today(), max: addDays(today(), 90) })}</div>
    <div class="study-calendar-columns"><section><div class="panel-header"><h2>${h(t('Calendar'))}</h2><span class="badge neutral">${h(t('Available'))} ${available.size}</span></div><div class="study-calendar-times">${calendar || `<p class="empty small">${h(t('No open times on this day.'))}</p>`}</div></section>
    <section><div class="panel-header"><h2>${h(t('Without a time'))}</h2><span class="badge neutral">${waiting.length}</span></div><div class="study-waiting">${waiting.map(entry => `<article class="study-waiting-row" data-study-order="${h(entry.id)}"><div><strong>${h(patientOf(entry.order)?.name || entry.order.patientId)}</strong>${entry.kind === 'imaging' && !entry.order.machineId ? `<span class="badge neutral">${h(t('Machine not recorded'))}</span>` : ''}<p class="small muted">${resource ? `${r(entry.order.label)} · ` : ''}${r(entry.order.priority)} · ${h(entry.order.requester || '')}</p></div>${assign(entry)}</article>`).join('') || `<p class="empty small">${h(t('No orders waiting for a time.'))}</p>`}</div></section></div>
    <details class="study-hours"><summary>${h(t('Open hours'))} <span class="small muted">(${hours.length})</span></summary>${resource ? `<strong>${machineLabel(resource)}</strong>` : ''}${hours.map(slot => `<div class="study-hours-row"><span>${h(slot.from)}–${h(slot.to)}</span><button class="text-button" data-study-close="${h(slot.id)}">${h(t('Close times'))}</button></div>`).join('') || `<p class="small muted">${h(t('No open times on this day.'))}</p>`}${blocks.map(row => `<div class="study-hours-row"><span>${h(row.from)}–${h(row.to)} · ${h(t('Blocked period'))}</span></div>`).join('')}${studyHours.length ? `<div class="study-legacy-hours"><div class="spread"><strong>${h(t('Study-specific hours'))}</strong><button class="text-button" data-study-action="open-study-slot">${h(t('Edit study-specific hours'))}</button></div><p class="small muted">${h(t('Saved study-specific hours limit room availability.'))}</p>${studyHours.map(slot => `<div class="study-hours-row"><span>${h(slot.from)}–${h(slot.to)}${slot.status !== 'Open' ? ` · ${r(slot.status)}` : ''}</span>${slot.status === 'Open' ? `<button class="text-button" data-study-close="${h(slot.id)}">${h(t('Close times'))}</button>` : ''}</div>`).join('')}</div>` : ''}</details></section>`;
}

let hoursEditor;
function dayHoursDraft(day) {
  if (!hoursEditor.drafts.has(day)) {
    const target = { ...hoursEditor.target, date: day }, slots = book().slots;
    const rows = studyHoursRows(slots, target);
    const intervals = status => rows.filter(row => row.status === status).map(({ from, to }) => ({ from, to })).sort((a, b) => a.from.localeCompare(b.from));
    hoursEditor.drafts.set(day, { periods: intervals('Open'), blocks: intervals('Blocked'), expectedVersion: studyHoursVersion(slots, target) });
  }
  return hoursEditor.drafts.get(day);
}
const readHoursPeriods = (form, kind = 'hours') => [...form.querySelectorAll(`[data-study-${kind}-period]`)].map(row => ({ from: row.querySelector(`[data-study-${kind}-from]`).value, to: row.querySelector(`[data-study-${kind}-to]`).value }));
export function hoursPeriodFields(periods, kind = 'hours') {
  const id = kind === 'hours' ? 'study-slot' : 'study-block';
  return periods.map((period, index) => `<div class="study-hours-period" data-study-${kind}-period="${index}" role="group" aria-label="${h(t('Interval {number}', { number: index + 1 }))}">${field('Start time', input(`${id}-from${index ? '-' + index : ''}`, 'Start time', period.from, `type="time" data-study-${kind}-from required`))}${field('End time', input(`${id}-to${index ? '-' + index : ''}`, 'End time', period.to, `type="time" data-study-${kind}-to required`))}<button type="button" class="text-button" data-study-${kind}-remove="${index}" aria-label="${h(t('Remove interval {number}', { number: index + 1 }))}">${h(t('Remove'))}</button></div>`).join('');
}
function renderHoursPeriods(form, periods, kind = 'hours') {
  form.querySelector(`#study-${kind}-periods`).innerHTML = hoursPeriodFields(periods, kind);
  if (kind === 'hours') form.querySelector('#study-hours-closed').hidden = Boolean(periods.length);
  form.querySelector(`[data-study-${kind}-add]`).disabled = periods.length >= 24;
}
function switchHoursDay(form, day) {
  dayHoursDraft(hoursEditor.day).periods = readHoursPeriods(form);
  dayHoursDraft(hoursEditor.day).blocks = readHoursPeriods(form, 'block');
  hoursEditor.day = day;
  const draft = dayHoursDraft(day);
  renderHoursPeriods(form, draft.periods);
  renderHoursPeriods(form, draft.blocks, 'block');
  form.querySelector('[data-study-hours-reload]').hidden = !draft.latest;
  form.querySelector('#dialog-error').hidden = true;
}
export function showStudyHours({ machineId, roomId, studyId, day = today() } = {}) {
  const config = state().orderConfig;
  const machine = machineId && config.machines.find(row => row.id === machineId);
  const room = roomId && config.rooms.find(row => row.id === roomId);
  const resource = machine || room;
  const study = !machineId && !roomId && studiesOf(config).find(row => row.id === studyId);
  if (!resource && !study) return;
  hoursEditor = { target: room ? { roomId } : machine ? { machineId: machine.id } : { studyId: study.id }, day, drafts: new Map() };
  const draft = dayHoursDraft(day);
  app.openDialog('Opening hours', `<form id="study-slot-form" class="stack"><strong>${resource ? machineLabel(resource) : r(study.label)}${resource ? ` · ${h(t('Minimum gap {minutes} min', { minutes: resource.gap || 0 }))}` : ''}</strong>${machine ? `<input type="hidden" id="study-slot-machine" value="${h(machine.id)}"/>` : ''}${field('Date', input('study-slot-day', 'Date', day, `type="date" min="${today()}" max="${addDays(today(), 90)}" required`))}<p class="small muted">${h(t('Add each opening interval for this date. Save applies to the selected date only.'))}</p><div id="study-hours-periods">${hoursPeriodFields(draft.periods)}</div><p id="study-hours-closed" class="small muted" role="status" ${draft.periods.length ? 'hidden' : ''}>${h(t('Closed day. Add an interval to open times.'))}</p>${addButton('Add interval', `data-study-hours-add ${draft.periods.length >= 24 ? 'disabled' : ''}`)}<div class="spread"><strong>${h(t('Blocked periods'))}</strong>${addButton('Add blocked period', 'data-study-block-add')}</div><div id="study-block-periods">${hoursPeriodFields(draft.blocks, 'block')}</div><p class="small muted">${h(t('Booked orders keep their time.'))}</p><button type="button" class="secondary-button" data-study-hours-reload hidden>${h(t('Reload saved hours'))}</button>${errorBox()}</form>`, footer('study-slot-form', 'Save day hours'));
}
function showOpenSlot(studyOnly = false) {
  const study = selectedStudy();
  if (!study) return;
  const machine = studyOnly ? null : selectedMachine(study);
  showStudyHours({ ...(!studyOnly && study.roomId ? { roomId: study.roomId } : machine ? { machineId: machine.id } : { studyId: study.id }), day: view().day });
}
function showCloseSlot(id) {
  const slot = openSlotById(book().slots, id);
  if (!slot) return;
  app.openDialog('Close times', `<form id="study-close-form" class="stack" data-slot="${h(id)}"><p>${h(slot.date)} · ${h(slot.from)}–${h(slot.to)}</p><p>${h(t('Booked orders keep their time.'))}</p>${errorBox()}</form>`, footer('study-close-form', 'Close times'));
}
function assignmentOf(kind, id) {
  const current = book();
  const order = (kind === 'imaging' ? current.imagingOrders : current.serviceOrders).find(order => order.id === id);
  const study = order && (kind === 'imaging' ? imagingStudyOf(current.config, order) : studiesOf(current.config).find(study => study.id === order.serviceId));
  // SIM16 3e: the ordering doctor changes the time of a waiting imaging order from the order dialog.
  const orderer = kind === 'imaging' && state().role === 'clinician' && canPrescribe(state().currentUser) && Boolean(order?.scheduledAt);
  return order && study && (performsStudy(state().currentUser, state().role, study) || orderer) && (kind !== 'imaging' || statusOf({ kind, id, order }) === 'Scheduled') ? { order, study, agreed: orderer && order.priority !== 'Routine' } : null;
}
function showAssignment(key) {
  const [kind, id] = key.split('|'), entry = assignmentOf(kind, id);
  if (!entry) return;
  const { order, study } = entry, at = kind === 'imaging' ? order.scheduledAt : order.plannedAt;
  const day = at && tallinnDate(at) >= today() ? tallinnDate(at) : undefined;
  // An urgent order is not booked into a slot: its orderer enters the agreed time.
  const picker = entry.agreed ? app.timeField('assignment-agreed-at', 'Agreed time', at) : studyTimeFields(study, book(), { prefix: 'assignment', day, at, exceptId: id, allowUntimed: false, machineId: order.machineId || view().machineId });
  app.openDialog(at ? 'Change time' : 'Assign time', `<form id="study-assignment-form" class="stack" data-kind="${h(kind)}" data-id="${h(id)}" data-version="${h(order.version)}">${app.patientIdentity?.(patientOf(order)) || ''}<strong>${r(study.label)}</strong><div id="study-assignment-picker">${picker}</div>${errorBox()}</form>`, footer('study-assignment-form', 'Save'));
}

export function installStudyScheduling(context) {
  app = context;
  installStudyGrid(app.dialog);
  const changingDays = new WeakMap();
  // Composers replace their picker on date changes; retain the selected clock when it stays free.
  document.addEventListener('change', event => {
    if (!event.target.id.endsWith('-day')) return;
    const picker = event.target.closest('.study-time-fields');
    if (!picker) return;
    const timeId = picker.dataset.schedulingTimeId, selected = picker.querySelector(`#${timeId}`).value;
    changingDays.set(event, { timeId, clock: selected ? time(selected) : null });
  }, true);
  document.addEventListener('change', event => {
    const previous = changingDays.get(event), picker = event.target.closest('.study-time-fields');
    const input = previous ? app.dialog.querySelector(`#${previous.timeId}`) : picker?.querySelector(`input[id="${picker.dataset.schedulingTimeId}"]`);
    if (!input) return;
    if (previous?.clock) {
      const current = input.closest('.study-time-fields'), matching = [...current.querySelectorAll('[data-scheduling-choice][data-scheduling-at]')].find(choice => time(choice.dataset.schedulingAt) === previous.clock);
      if (matching) input.value = matching.dataset.schedulingChoice;
    }
    syncAppointmentTime(input);
    paintStudyGrid(input.closest('.study-time-fields')?.querySelector('.study-grid'));
  });
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./study-scheduling.css', import.meta.url).href }));
  const click = event => {
    if (handleCalendarNavigation(event, 'study-calendar', ({ date }) => { view().day = date; app.render(); })) return;
    const picker = event.target.closest('.study-time-fields');
    if (picker && handleAppointmentTimeClick(event)) return;
    if (picker && handleCalendarNavigation(event, picker.querySelector('[data-scheduling-prefix]').dataset.schedulingPrefix, ({ date }) => {
      const input = picker.querySelector('[data-scheduling-prefix] input[id]');
      input.value = date;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })) return;
    const target = event.target.closest('[data-study-open], [data-study-action], [data-study-assign], [data-study-close], [data-study-hours-machine], [data-study-hours-room]');
    if (!target) return;
    if (target.hasAttribute('data-study-open')) { state().module = 'care'; state().careView = 'study-scheduling'; app.render(); }
    if (target.dataset.studyAction === 'open-slot') showOpenSlot();
    if (target.dataset.studyAction === 'open-study-slot') showOpenSlot(true);
    if (target.dataset.studyAssign) showAssignment(target.dataset.studyAssign);
    if (target.dataset.studyClose) showCloseSlot(target.dataset.studyClose);
    if (target.dataset.studyHoursRoom) showStudyHours({ roomId: target.dataset.studyHoursRoom });
    if (target.dataset.studyHoursMachine) showStudyHours({ machineId: target.dataset.studyHoursMachine });
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('click', event => {
    const target = event.target.closest('[data-study-block-add], [data-study-block-remove], [data-study-hours-add], [data-study-hours-remove], [data-study-hours-reload]');
    if (!target || target.disabled) return;
    const kind = target.matches('[data-study-block-add], [data-study-block-remove]') ? 'block' : 'hours';
    const form = target.closest('#study-slot-form'), periods = readHoursPeriods(form, kind);
    let focusIndex;
    if (target.hasAttribute(`data-study-${kind}-add`)) {
      const from = periods.at(-1)?.to || (kind === 'block' ? '12:00' : '08:00'), start = Number(from.slice(0, 2)) * 60 + Number(from.slice(3)), end = Math.min(23 * 60 + 59, start + 60);
      periods.push({ from, to: end > start ? `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}` : '' });
      focusIndex = periods.length - 1;
    } else if (target.hasAttribute(`data-study-${kind}-remove`)) {
      const index = Number(target.getAttribute(`data-study-${kind}-remove`));
      periods.splice(index, 1);
      focusIndex = Math.min(index, periods.length - 1);
    } else {
      const draft = dayHoursDraft(hoursEditor.day);
      if (!draft.latest) return;
      Object.assign(draft, draft.latest);
      delete draft.latest;
      renderHoursPeriods(form, draft.periods);
      renderHoursPeriods(form, draft.blocks, 'block');
      target.hidden = true;
      form.querySelector('#dialog-error').hidden = true;
      return;
    }
    renderHoursPeriods(form, periods, kind);
    queueMicrotask(() => (form.querySelector(`[data-study-${kind}-period="${focusIndex}"] [data-study-${kind}-from]`) || form.querySelector(`[data-study-${kind}-add]`))?.focus());
  });
  app.root.addEventListener('change', event => {
    if (handleCalendarNavigation(event, 'study-calendar', ({ date }) => { view().day = date; app.render(); })) return;
    if (event.target.id === 'study-calendar-study') { view().studyId = event.target.value; app.render(); }
    if (event.target.id === 'study-calendar-machine') { view().machineId = event.target.value; app.render(); }
  });
  app.dialog.addEventListener('change', event => {
    if (event.target.matches('.study-medication-check input[type="radio"]')) {
      const report = event.target.closest('fieldset').nextElementSibling;
      for (const input of report.querySelectorAll('[data-study-question]')) {
        input.disabled = event.target.value !== 'true';
        input.setCustomValidity('');
      }
    }
    if (event.target.matches('input[type="radio"][data-study-question]')) {
      app.dialog.querySelectorAll(`input[type="radio"][name="${event.target.name}"]`).forEach(input => input.setCustomValidity(''));
    }
    if (event.target.id === 'study-slot-day') {
      switchHoursDay(event.target.form, inputValue(event.target));
      return;
    }
    if (!['assignment-day', 'assignment-machine'].includes(event.target.id)) return;
    const form = event.target.form, entry = assignmentOf(form.dataset.kind, form.dataset.id);
    if (entry) app.dialog.querySelector('#study-assignment-picker').innerHTML = studyTimeFields(entry.study, book(), { prefix: 'assignment', ...(event.target.id === 'assignment-day' ? { day: inputValue(event.target) } : {}), machineId: readStudyMachine(app.dialog, 'assignment'), exceptId: entry.order.id, allowUntimed: false });
  });
  app.dialog.addEventListener('submit', event => {
    const form = event.target, read = id => inputValue(form.querySelector(`#${id}`));
    if (!['study-slot-form', 'study-close-form', 'study-assignment-form'].includes(form.id)) return;
    event.preventDefault();
    if (form.id === 'study-slot-form') {
      if (read('study-slot-day') !== hoursEditor.day) {
        switchHoursDay(form, read('study-slot-day'));
        return showError('Review the opening hours for this date, then save.');
      }
      const editor = hoursEditor, draft = dayHoursDraft(editor.day);
      draft.periods = readHoursPeriods(form);
      draft.blocks = readHoursPeriods(form, 'block');
      const body = { ...editor.target, date: read('study-slot-day'), periods: draft.periods, blocks: draft.blocks, expectedVersion: draft.expectedVersion };
      return app.saveChange('study-hours', body, 'Opening hours saved.', { errorId: 'dialog-error', afterSave() { view().day = body.date; if (body.machineId) view().machineId = body.machineId; }, onConflict(current) {
        if (hoursEditor !== editor || !current?.periods || typeof current.expectedVersion !== 'string') return;
        draft.latest = current;
        form.querySelector('[data-study-hours-reload]').hidden = false;
      } });
    }
    if (form.id === 'study-close-form') return app.saveChange(`study-slots/${encodeURIComponent(form.dataset.slot)}/close`, {}, 'Time slots closed.', { errorId: 'dialog-error' });
    const entry = assignmentOf(form.dataset.kind, form.dataset.id);
    if (!entry) return showError('The order was not found.');
    let at;
    try { at = entry.agreed ? app.readInputTime('#assignment-agreed-at') : readStudyTime(form, 'assignment'); } catch (error) { return showError(error); }
    if (!at) { showError(entry.agreed ? 'Enter the agreed time.' : 'Choose a free time.'); form.querySelector(entry.agreed ? '#assignment-agreed-at' : '#assignment-day').focus(); return; }
    app.saveChange(`${form.dataset.kind === 'imaging' ? 'imaging' : 'service'}-orders/${encodeURIComponent(form.dataset.id)}/schedule`, { expectedVersion: Number(form.dataset.version), [form.dataset.kind === 'imaging' ? 'scheduledAt' : 'plannedAt']: at, ...(form.dataset.kind === 'imaging' && !entry.agreed ? { machineId: readStudyMachine(form, 'assignment') } : {}) }, 'Study time updated.', { errorId: 'dialog-error' });
  });
}
