import { t, localeTag } from './i18n.js';
import { addDays, getDemoNow, tallinnDate } from './model.js';
import { parseDateInput } from './date-input.js';
import { h, input, inputValue } from './views.js';

if (globalThis.document?.head && !document.querySelector('[data-scheduling-styles]')) {
  const styles = document.createElement('link');
  styles.dataset.schedulingStyles = '';
  document.head.append(Object.assign(styles, { rel: 'stylesheet', href: new URL('./scheduling.css', import.meta.url).href }));
}

export function shiftCalendarDate(date, step, unit = 'day') {
  const day = parseDateInput(date);
  if (!day) return date;
  if (unit !== 'month') return addDays(day, step * (unit === 'week' ? 7 : 1));
  const target = new Date(`${day.slice(0, 7)}-01T12:00:00Z`);
  target.setUTCMonth(target.getUTCMonth() + step);
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.toISOString().slice(0, 7)}-${String(Math.min(Number(day.slice(8)), last)).padStart(2, '0')}`;
}

export function calendarDays(date, range = 'day') {
  const day = parseDateInput(date);
  if (!day) return [];
  if (range === 'month') {
    const first = `${day.slice(0, 7)}-01`;
    const count = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();
    return Array.from({ length: count }, (_, index) => addDays(first, index));
  }
  if (range === 'week') {
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay() || 7;
    return Array.from({ length: 7 }, (_, index) => addDays(day, index + 1 - weekday));
  }
  return [day];
}

const boundedDate = (date, min, max) => min && date < min ? min : max && date > max ? max : date;
export function calendarNavigation({ prefix, date, range = 'day', ranges = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']], dateId = `${prefix}-day`, today = tallinnDate(getDemoNow()), min = '', max = '', availableDates } = {}) {
  const labels = range === 'month' ? ['Previous month', 'Next month'] : range === 'week' ? ['Previous week', 'Next week'] : ['Previous day', 'Next day'];
  const button = (step, buttonUnit, label, content) => `<button type="button" class="secondary-button" data-scheduling-shift="${step}" data-scheduling-unit="${buttonUnit}" aria-label="${h(t(label))}" title="${h(t(label))}" ${boundedDate(shiftCalendarDate(date, step, buttonUnit), min, max) === date ? 'disabled' : ''}>${content}</button>`;
  const attributes = `type="date" ${min ? `min="${h(min)}"` : ''} ${max ? `max="${h(max)}"` : ''} ${availableDates ? `data-available-dates="${h(JSON.stringify(availableDates))}"` : ''} required`;
  return `<div class="scheduling-navigation" data-scheduling-prefix="${h(prefix)}" data-scheduling-date="${h(date)}" data-scheduling-range="${h(range)}" data-scheduling-today-date="${h(today)}" data-scheduling-min="${h(min)}" data-scheduling-max="${h(max)}">
    ${ranges.length ? `<div class="segmented" role="group" aria-label="${h(t('Calendar range'))}">${ranges.map(([id, label]) => `<button type="button" data-scheduling-view="${h(id)}" aria-pressed="${id === range}">${h(t(label))}</button>`).join('')}</div>` : ''}
    ${range === 'all' ? '' : `<div class="scheduling-date-navigation">${button(-1, range, labels[0], '‹')}<label class="field"><span class="sr-only">${h(t('Date'))}</span>${input(dateId, 'Date', date, attributes)}</label>${button(1, range, labels[1], '›')}<button type="button" class="secondary-button" data-scheduling-today>${h(t('Today'))}</button></div>
    ${range === 'month' ? '' : `<div class="scheduling-month-navigation">${button(-1, 'month', 'Previous month', `− ${h(t('Month'))}`)}${button(1, 'month', 'Next month', `+&nbsp;${h(t('Month'))}`)}</div>`}`}
  </div>`;
}

// Removing a focused date field can emit another change while the new calendar renders.
const navigating = new WeakSet();
export function handleCalendarNavigation(event, prefix, onChange) {
  const navigation = event.target.closest('[data-scheduling-prefix]');
  if (!navigation || navigation.dataset.schedulingPrefix !== prefix) return false;
  if (navigating.has(navigation)) return true;
  let date = navigation.dataset.schedulingDate, range = navigation.dataset.schedulingRange;
  const target = event.type === 'click' ? event.target.closest('button') : event.target;
  if (!target || target.disabled) return false;
  if (event.type === 'change' && target === navigation.querySelector('input[id]')) {
    if (!target.checkValidity()) return true;
    date = inputValue(target);
    if (!parseDateInput(date)) return true;
  } else if (event.type === 'click' && target.dataset.schedulingView) range = target.dataset.schedulingView;
  else if (event.type === 'click' && target.hasAttribute('data-scheduling-shift')) date = shiftCalendarDate(date, Number(target.dataset.schedulingShift), target.dataset.schedulingUnit);
  else if (event.type === 'click' && target.hasAttribute('data-scheduling-today')) date = navigation.dataset.schedulingTodayDate;
  else return false;
  date = boundedDate(date, navigation.dataset.schedulingMin, navigation.dataset.schedulingMax);
  navigating.add(navigation);
  try { onChange({ date, range }); } finally { navigating.delete(navigation); }
  if (globalThis.document && !target.isConnected) {
    const current = [...document.querySelectorAll('[data-scheduling-prefix]')].find(element => element.dataset.schedulingPrefix === prefix);
    const action = ['schedulingView', 'schedulingShift', 'schedulingToday'].find(key => target.dataset[key] !== undefined);
    const replacement = target.id ? document.getElementById(target.id) : action && [...current?.querySelectorAll('button') || []].find(button => button.dataset[action] === target.dataset[action] && button.dataset.schedulingUnit === target.dataset.schedulingUnit && !button.disabled);
    (replacement || current?.querySelector('input[id]'))?.focus();
  }
  return true;
}

const clock = at => new Intl.DateTimeFormat(localeTag(), { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));
const minuteOf = at => { const [hour, minute] = clock(at).split(':').map(Number); return hour * 60 + minute; };
const dateLabel = day => new Intl.DateTimeFormat(localeTag(), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${day}T12:00:00Z`));
const timeRange = entry => clock(entry.at) + (entry.end ? `–${clock(entry.end)}` : '');

export function schedulingTimetable({ prefix, className = '', columns = [], entries = [], selected, selectedColumn, renderEntry, renderColumn } = {}) {
  const timed = entries.filter(entry => Number.isFinite(Date.parse(entry.at)));
  const positions = timed.map(entry => {
    const end = entry.end && Date.parse(entry.end) > Date.parse(entry.at) ? tallinnDate(entry.end) > tallinnDate(entry.at) ? 1440 : minuteOf(entry.end) : minuteOf(entry.at) + 1;
    const hour = Math.floor(minuteOf(entry.at) / 60);
    return { entry, hour, endHour: Math.max(hour, Math.ceil(end / 60) - 1) };
  });
  const firstHour = positions.length ? Math.min(...positions.map(position => position.hour)) : 8;
  const lastHour = positions.length ? Math.max(...positions.map(position => position.endHour)) : 8;
  const cells = new Map();
  for (const { entry, hour } of positions.toSorted((a, b) => Date.parse(a.entry.at) - Date.parse(b.entry.at))) {
    if (!cells.has(entry.columnId)) cells.set(entry.columnId, new Map());
    const hours = cells.get(entry.columnId);
    if (!hours.has(hour)) hours.set(hour, []);
    hours.get(hour).push(entry);
  }
  const content = entry => renderEntry ? renderEntry(entry) : `<time>${h(timeRange(entry))}</time><strong>${h(entry.label)}</strong>${entry.detail ? `<span class="small">${h(entry.detail)}</span>` : ''}`;
  const item = entry => {
    const kind = ['free', 'booked', 'blocked'].includes(entry.kind) ? entry.kind : 'booked', chosen = String(entry.id) === String(selected);
    const attributes = `class="scheduling-entry ${kind}${chosen ? ' selected' : ''}" data-scheduling-entry="${h(entry.id)}"`;
    return !renderEntry && kind === 'free' ? `<button type="button" ${attributes} data-scheduling-choice="${h(entry.id)}" aria-pressed="${chosen}" aria-label="${h(entry.choiceLabel || `${timeRange(entry)} · ${entry.label}`)}" data-scheduling-at="${h(entry.at)}" data-scheduling-label="${h(entry.choiceLabel || entry.label)}" data-scheduling-resource="${h(entry.resourceLabel || '')}">${content(entry)}</button>` : `<div ${attributes}>${content(entry)}</div>`;
  };
  return `<div class="table-scroll scheduling-timetable ${h(className)}" data-scheduling-timetable="${h(prefix)}" tabindex="0" role="region" aria-label="${h(t('Calendar'))}"><table><thead><tr><th scope="col">${h(t('Time'))}</th>${columns.map(column => `<th scope="col" data-scheduling-column="${h(column.id)}" class="${column.id === selectedColumn ? 'scheduling-selected-column' : ''}">${renderColumn ? renderColumn(column) : `<strong>${h(column.label)}</strong>${column.detail ? `<span class="small muted">${h(column.detail)}</span>` : ''}`}</th>`).join('')}</tr></thead><tbody>${Array.from({ length: lastHour - firstHour + 1 }, (_, index) => {
    const hour = firstHour + index;
    return `<tr><th scope="row" class="scheduling-hour"><time>${String(hour).padStart(2, '0')}:00</time></th>${columns.map(column => `<td class="${column.id === selectedColumn ? 'scheduling-selected-column' : ''}"><div class="scheduling-cell-entries">${(cells.get(column.id)?.get(hour) || []).map(item).join('')}</div></td>`).join('')}</tr>`;
  }).join('')}</tbody></table></div>`;
}

function monthCalendar({ day, min, max, availableDates, highlightedDates }) {
  const month = day.slice(0, 7), days = calendarDays(day, 'month');
  if (!days.length) return '';
  const first = days[0], offset = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7, available = availableDates && new Set(availableDates);
  const weekdays = Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat(localeTag(), { weekday: 'short', timeZone: 'UTC' }).format(new Date(`2026-01-${String(index + 5).padStart(2, '0')}T12:00:00Z`)));
  const count = Math.ceil((offset + days.length) / 7) * 7;
  return `<section class="scheduling-month-calendar"><h3>${h(new Intl.DateTimeFormat(localeTag(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T12:00:00Z`)))}</h3><table role="grid" aria-label="${h(t('Choose date'))}"><thead><tr>${weekdays.map(label => `<th scope="col">${h(label)}</th>`).join('')}</tr></thead><tbody>${Array.from({ length: count / 7 }, (_, row) => `<tr>${Array.from({ length: 7 }, (_, index) => {
    const date = days[row * 7 + index - offset];
    if (!date) return '<td></td>';
    const disabled = min && date < min || max && date > max || available && !available.has(date);
    const free = highlightedDates?.has(date);
    return `<td><button type="button" data-scheduling-date-choice="${date}" ${free ? 'class="has-free-times"' : ''} aria-label="${h(dateLabel(date) + (free ? ' · ' + t('Available appointments') : ''))}" aria-pressed="${date === day}" ${date === tallinnDate(getDemoNow()) ? 'aria-current="date"' : ''} ${disabled ? 'disabled' : ''}>${Number(date.slice(8))}</button></td>`;
  }).join('')}</tr>`).join('')}</tbody></table></section>`;
}

const selectedAppointment = (day, choice, allowUntimed) => t('Selected appointment: {appointment}', { appointment: choice ? `${dateLabel(day)} · ${choice.label}${choice.resourceLabel && !choice.label.includes(choice.resourceLabel) ? ` · ${choice.resourceLabel}` : ''}` : t(allowUntimed ? 'Without a time' : 'Choose…') });
export function appointmentTimeFields({ prefix, day, choices = [], selected, timeId = `${prefix}-time`, min = '', max = '', availableDates, highlightedDates, allowUntimed = false, emptyMessage = 'No free times on this day.', className = '', columns, busyEntries = [], timeGrid } = {}) {
  // SIM14 5N6: nothing is chosen until the user picks a time (callers pass the time to keep, e.g. a moved booking's).
  const selectedValue = choices.some(choice => choice.value === selected) ? selected : '';
  const choice = choices.find(entry => entry.value === selectedValue);
  const resources = columns || [...new Map([...choices, ...busyEntries].map(entry => [entry.resourceId || entry.columnId || day, { id: entry.resourceId || entry.columnId || day, label: entry.resourceLabel || dateLabel(day) }])).values()];
  const entries = [...choices.map(entry => ({ ...entry, id: entry.value, columnId: entry.resourceId || day, label: t('Available'), choiceLabel: entry.label, kind: 'free' })), ...busyEntries];
  return `<div class="scheduling-time-fields ${h(className)}" data-scheduling-time-id="${h(timeId)}" data-scheduling-allow-untimed="${allowUntimed}"><input type="hidden" id="${h(timeId)}" value="${h(selectedValue)}"/>${calendarNavigation({ prefix, date: day, ranges: [], min, max, availableDates })}<p class="scheduling-selected-time" data-scheduling-selected role="status">${h(selectedAppointment(day, choice, allowUntimed))}</p><div class="scheduling-appointment-layout">${monthCalendar({ day, min, max, availableDates, highlightedDates })}<div class="scheduling-appointment-times">${timeGrid ?? (resources.length ? schedulingTimetable({ prefix, columns: resources, entries, selected: selectedValue }) : '')}${choices.length ? '' : `<p class="small muted">${h(t(emptyMessage))}</p>`}</div></div>${allowUntimed ? `<button type="button" class="secondary-button scheduling-untimed" data-scheduling-choice="" aria-pressed="${selectedValue === ''}">${h(t('Without a time'))}</button>` : ''}</div>`;
}

export function syncAppointmentTime(input) {
  const picker = input.closest('[data-scheduling-time-id]');
  if (!picker) return;
  let selected;
  for (const choice of picker.querySelectorAll('[data-scheduling-choice]')) {
    const chosen = choice.dataset.schedulingChoice === input.value;
    choice.setAttribute('aria-pressed', String(chosen));
    choice.classList.toggle('selected', chosen);
    if (chosen && input.value) selected = { label: choice.dataset.schedulingLabel, resourceLabel: choice.dataset.schedulingResource };
  }
  const day = picker.querySelector('[data-scheduling-prefix]').dataset.schedulingDate;
  picker.querySelector('[data-scheduling-selected]').textContent = selectedAppointment(day, selected, picker.dataset.schedulingAllowUntimed === 'true');
}

export function handleAppointmentTimeClick(event) {
  const picker = event.target.closest('[data-scheduling-time-id]');
  if (!picker) return false;
  const target = event.target.closest('[data-scheduling-date-choice], [data-scheduling-choice]');
  if (!target || target.disabled) return false;
  const timeId = picker.dataset.schedulingTimeId, day = target.dataset.schedulingDateChoice, value = target.dataset.schedulingChoice;
  const input = day ? picker.querySelector('[data-scheduling-prefix] input[id]') : picker.querySelector(`input[id="${timeId}"]`);
  input.value = day || value;
  if (!day) syncAppointmentTime(input);
  input.dispatchEvent(new Event('change', { bubbles: true }));
  const current = globalThis.document ? [...document.querySelectorAll('[data-scheduling-time-id]')].find(element => element.dataset.schedulingTimeId === timeId) : picker;
  const replacement = current && [...current.querySelectorAll(day ? '[data-scheduling-date-choice]' : '[data-scheduling-choice]')].find(element => day ? element.dataset.schedulingDateChoice === day : element.dataset.schedulingChoice === value);
  replacement?.focus();
  return true;
}
