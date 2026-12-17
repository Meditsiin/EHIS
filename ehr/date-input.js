// Clinical dates read day first; shared clock pickers use 24 hours independently of the system locale.
import { getLanguage, localeTag, t } from './i18n.js';
import { getDemoNow, tallinnMinute, today } from './model.js';

export const dateInputPattern = (language = getLanguage()) => language === 'et' ? 'pp.kk.aaaa' : 'DD/MM/YYYY';
export function parseDateInput(value) {
  const text = String(value ?? '').trim().replace(/^(\d{2})(\d{2})(\d{4})$/, '$1.$2.$3');
  if (!text) return '';
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/), dayFirst = text.match(/^(\d{1,2})([./])(\d{1,2})\2(\d{4})$/);
  if (!iso && !dayFirst) return null;
  const [year, month, day] = iso ? iso.slice(1) : [dayFirst[4], dayFirst[3].padStart(2, '0'), dayFirst[1].padStart(2, '0')];
  const canonical = `${year}-${month}-${day}`, parsed = new Date(canonical + 'T00:00:00Z');
  return Number(year) > 0 && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === canonical ? canonical : null;
}
export function formatDateInput(value, language = getLanguage()) {
  const iso = parseDateInput(value);
  if (!iso) return String(value ?? '');
  const [year, month, day] = iso.split('-');
  return [day, month, year].join(language === 'et' ? '.' : '/');
}
export function parseDateTimeInput(value) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const match = text.match(/^(\d{4}-\d{2}-\d{2}|\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{8})[ ,T]+(\d[\d:.]*)$/);
  if (!match) return null;
  const date = parseDateInput(match[1].replace(/^(\d{1,2})-(\d{1,2})-(\d{4})$/, '$1.$2.$3'));
  const time = parseTimeInput(match[2]);
  return date && time ? `${date}T${time}` : null;
}
export function formatDateTimeInput(value, language = getLanguage()) {
  const canonical = parseDateTimeInput(value);
  if (!canonical) return String(value ?? '');
  const [day, clock] = canonical.split('T');
  return `${formatDateInput(day, language)} ${clock}`;
}
export function parseTimeInput(value) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  // One or two digits name the hour. If minutes are supplied, require both digits.
  const match = text.match(/^([01]?\d|2[0-3])(?:[:.]?([0-5]\d))?$/);
  return match ? `${match[1].padStart(2, '0')}:${match[2] ?? '00'}` : null;
}
export function dateInputError(value, { min, max, required = false } = {}) {
  const iso = parseDateInput(value);
  if (iso === '') return required ? 'required' : '';
  if (iso === null) return 'format';
  if (min && iso < min) return 'min';
  if (max && iso > max) return 'max';
  return '';
}
// Non-date values are unchanged; callers retain their existing trimming and empty-value rules.
export const inputValue = input => input?.matches?.('input[data-clock-time]') ? parseTimeInput(input.value) ?? input.value : input?.matches?.('input[data-calendar-date], input[type="date"]') ? parseDateInput(input.value) ?? input.value : input?.value;

let calendarId = 0;
function calendarPicker(input, button, wrapper, type) {
  const withClock = type !== 'date', withDate = type !== 'time';
  // Validate choices without changing the form field or firing invalid events while browsing.
  const probe = document.createElement('input');
  probe.type = type;
  const popup = document.createElement('span');
  popup.id = `date-picker-${++calendarId}`;
  popup.className = 'date-picker-popover';
  popup.setAttribute('popover', 'auto');
  popup.setAttribute('role', 'dialog');
  popup.tabIndex = -1;
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', popup.id);
  wrapper.append(popup);
  let dates = null, month = '', focused = '', selected = '', clock = '', expanded = false;
  const dateOf = day => new Date(`${day}T12:00:00Z`);
  const monthOf = (value, delta) => {
    const date = dateOf(`${value}-01`);
    date.setUTCMonth(date.getUTCMonth() + delta);
    return date.toISOString().slice(0, 7);
  };
  const allowed = day => (!dates || dates.includes(day)) && (!input.min || day >= input.min.slice(0, 10)) && (!input.max || day <= input.max.slice(0, 10));
  const daysOfMonth = () => Array.from({ length: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate() }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`);
  const position = () => {
    const anchor = wrapper.getBoundingClientRect(), box = popup.getBoundingClientRect();
    popup.style.left = `${Math.max(12, Math.min(anchor.left, innerWidth - box.width - 12))}px`;
    popup.style.top = `${Math.max(12, Math.min(anchor.bottom + 4, innerHeight - box.height - 12))}px`;
  };
  popup.positionDatePicker = position;
  const twoDigits = n => String(n).padStart(2, '0');
  const syncLimits = () => {
    for (const name of ['min', 'max', 'step']) probe[name] = input.getAttribute(name) || '';
  };
  const validTime = time => {
    probe.value = (withDate ? selected + 'T' : '') + time;
    return Boolean(probe.value) && probe.validity.valid;
  };
  const clockButtons = (key, label, count, step) => {
    const buttons = Array.from({ length: count }, (_, index) => {
      const value = twoDigits(index * step);
      return `<button type="button" tabindex="-1" data-clock-${key}="${value}" aria-label="${label} ${value}">${value}</button>`;
    });
    return `<span class="clock-options" role="group" aria-label="${label}"><span>${label}</span>${buttons.join('')}</span>`;
  };
  const clockParts = () => (parseTimeInput(clock) || (/^([01]\d|2[0-3]):$/.test(clock) ? clock : ':')).split(':');
  const updateClock = (checkHours = false) => {
    if (!expanded) return;
    const [hour, minute] = clockParts();
    for (const button of popup.querySelectorAll('[data-clock-hour]')) {
      const hh = button.dataset.clockHour;
      button.setAttribute('aria-pressed', String(hour === hh));
      if (checkHours) {
        // A boundary hour can have only a few available minutes, including off-grid ones.
        let m = 0;
        while (m < 60 && !validTime(hh + ':' + twoDigits(m))) m++;
        button.disabled = m === 60;
      }
    }
    for (const button of popup.querySelectorAll('[data-clock-minute]')) {
      const mm = button.dataset.clockMinute;
      button.setAttribute('aria-pressed', String(minute === mm));
      button.disabled = !hour || !validTime(hour + ':' + mm);
    }
  };
  const render = () => {
    const first = dateOf(`${month}-01`), offset = (first.getUTCDay() + 6) % 7;
    const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const inMonth = daysOfMonth().filter(allowed);
    if (!inMonth.includes(focused)) focused = inMonth.includes(selected) ? selected : inMonth[0] || '';
    const weekdays = Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat(localeTag(), { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 5 + index))));
    const cells = Array.from({ length: Math.ceil((count + offset) / 7) * 7 }, (_, index) => {
      const number = index - offset + 1;
      if (number < 1 || number > count) return '<td></td>';
      const day = `${month}-${String(number).padStart(2, '0')}`;
      return `<td><button type="button" data-calendar-day="${day}" aria-label="${new Intl.DateTimeFormat(localeTag(), { dateStyle: 'full', timeZone: 'UTC' }).format(dateOf(day))}" aria-pressed="${day === selected}" tabindex="${day === focused ? '0' : '-1'}" ${allowed(day) ? '' : 'disabled'}>${number}</button></td>`;
    });
    popup.setAttribute('aria-label', t(withClock ? withDate ? 'Choose date and time' : 'Choose time' : 'Choose date'));
    popup.innerHTML = (withDate ? `<span class="date-picker-heading"><button type="button" class="icon-button" data-calendar-month="-1" aria-label="${t('Previous month')}" ${input.min && month <= input.min.slice(0, 7) ? 'disabled' : ''}>‹</button><strong class="date-picker-month" id="${popup.id}-month">${new Intl.DateTimeFormat(localeTag(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first)}</strong><button type="button" class="icon-button" data-calendar-month="1" aria-label="${t('Next month')}" ${input.max && month >= input.max.slice(0, 7) ? 'disabled' : ''}>›</button></span><table role="grid" aria-labelledby="${popup.id}-month"><thead><tr>${weekdays.map(day => `<th scope="col">${day}</th>`).join('')}</tr></thead><tbody>${Array.from({ length: cells.length / 7 }, (_, row) => `<tr>${cells.slice(row * 7, row * 7 + 7).join('')}</tr>`).join('')}</tbody></table>` : '')
      + (withClock ? `<span class="date-picker-clock">
          <span class="clock-part">
            <input type="text" inputmode="numeric" form="" autocomplete="off" data-picker-time aria-label="${t('Choose time')}" placeholder="HH:MM"/>
            <button type="button" class="secondary-button" data-clock-toggle aria-expanded="${expanded}" aria-controls="${popup.id}-choices">${t('Time options')}<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
            <button type="button" class="text-button" data-picker-now>${t('Now')}</button></span>
        </span><span class="clock-choices" id="${popup.id}-choices" ${expanded ? '' : 'hidden'}>
          ${clockButtons('hour', t('Hour'), 24, 1)}
          ${clockButtons('minute', t('Minute'), 12, 5)}
        </span><span class="date-picker-actions"><span class="date-picker-error" data-picker-error role="alert" hidden></span><button type="button" class="secondary-button" data-picker-cancel>${t('Cancel')}</button><button type="button" class="primary-button" data-picker-apply>${t('Save')}</button></span>` : '')
      + (dates ? `<span class="small muted" role="status">${t(dates.length ? 'Only dates with free times can be selected.' : 'No free times in the next 90 days.')}</span>` : '');
    if (withClock) {
      popup.querySelector('[data-picker-time]').value = clock;
      syncLimits();
      updateClock(true);
    }
    position();
  };
  const focusDay = () => popup.querySelector('[data-calendar-day][tabindex="0"]')?.focus();
  const cancel = () => {
    popup.hidePopover(); button.focus();
    input.dispatchEvent(new CustomEvent('date-picker-cancel', { bubbles: true }));
  };
  const commit = () => {
    if (input.disabled || input.readOnly) return cancel();
    const time = parseTimeInput(clock);
    const value = withDate ? withClock ? `${selected}T${time}` : selected : time;
    if (withClock) {
      syncLimits();
      if (!time || (withDate && !allowed(selected)) || !validTime(time)) {
        const error = popup.querySelector('[data-picker-error]');
        error.textContent = t(withDate ? 'Choose a valid local date and time.' : 'Choose a valid time.'); error.hidden = false;
        return;
      }
    }
    input.value = input.type === 'datetime-local' ? value : withDate ? withClock ? formatDateTimeInput(value) : formatDateInput(value) : value;
    popup.hidePopover(); input.focus();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new CustomEvent('date-picker-commit', { bubbles: true }));
  };
  const clockField = '[data-picker-time]';
  const setClock = value => {
    clock = value;
    popup.querySelector(clockField).value = value;
    updateClock();
    popup.querySelector('[data-picker-error]').hidden = true;
  };
  popup.addEventListener('focusin', event => {
    if (event.target.matches(clockField)) event.target.select();
  });
  popup.addEventListener('input', event => {
    if (!event.target.matches(clockField)) return;
    event.stopPropagation();
    setClock(event.target.value);
  });
  popup.addEventListener('change', event => {
    if (!event.target.matches(clockField)) return;
    event.stopPropagation();
    setClock(parseTimeInput(clock) || clock);
  });
  popup.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target || target.disabled) return;
    if (target.hasAttribute('data-picker-cancel')) return cancel();
    if (target.hasAttribute('data-picker-apply')) return commit();
    if (target.hasAttribute('data-clock-toggle')) {
      expanded = !expanded;
      target.setAttribute('aria-expanded', String(expanded));
      popup.querySelector('.clock-choices').hidden = !expanded;
      syncLimits();
      updateClock(true);
      position();
      return;
    }
    if (target.matches('[data-clock-hour],[data-clock-minute]')) {
      const [hour, minute] = clockParts();
      setClock((target.dataset.clockHour || hour) + ':' + (target.dataset.clockMinute || minute));
      return;
    }
    if (target.hasAttribute('data-picker-now')) {
      const now = tallinnMinute(getDemoNow());
      if (withDate) { focused = selected = now.slice(0, 10); month = selected.slice(0, 7); }
      clock = now.slice(-5);
      render();
      return commit();
    }
    if (target.dataset.calendarMonth) {
      const delta = Number(target.dataset.calendarMonth);
      month = monthOf(month, delta);
      render();
      if (focused) focusDay();
      else popup.querySelector('[data-calendar-month]:not(:disabled)')?.focus();
    } else if (target.dataset.calendarDay) {
      selected = focused = target.dataset.calendarDay;
      if (withClock) { render(); focusDay(); }
      else commit();
    }
  });
  popup.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); return; }
    // Type HHMM immediately after choosing a day or opening a standalone clock.
    const day = event.target.dataset.calendarDay;
    if (withClock && (day || event.target === popup) && /^\d$/.test(event.key) && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault(); event.stopPropagation();
      if (day && selected !== day) {
        selected = focused = day;
        render();
      }
      const field = popup.querySelector(clockField);
      field.focus();
      setClock(event.key);
      return;
    }
    if (event.target.matches(clockField) && ['Enter', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      if (event.key === 'Enter') return commit();
      if (!parseTimeInput(clock)) return;
      const [hour, minute] = clockParts(), delta = event.key === 'ArrowUp' ? 1 : -1;
      const adjustHour = event.shiftKey || event.target.selectionEnd <= 2;
      setClock(adjustHour ? twoDigits((Number(hour) + delta + 24) % 24) + ':' + minute
        : hour + ':' + twoDigits((Number(minute) + delta + 60) % 60));
      event.target.setSelectionRange(adjustHour ? 0 : 3, adjustHour ? 2 : 5);
      return;
    }
    if (!day || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      popup.querySelector(`[data-calendar-month="${event.key === 'PageUp' ? -1 : 1}"]:not(:disabled)`)?.click();
      return;
    }
    const inMonth = daysOfMonth().filter(allowed);
    if (event.key === 'Home' || event.key === 'End') focused = event.key === 'Home' ? inMonth[0] : inMonth.at(-1);
    else {
      const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
      const target = dateOf(day); target.setUTCDate(target.getUTCDate() + delta);
      const targetDay = target.toISOString().slice(0, 10);
      focused = dates ? (delta > 0 ? dates.find(item => item >= targetDay && allowed(item)) : dates.findLast(item => item <= targetDay && allowed(item))) || day
        : input.min && targetDay < input.min.slice(0, 10) ? input.min.slice(0, 10) : input.max && targetDay > input.max.slice(0, 10) ? input.max.slice(0, 10) : targetDay;
    }
    month = focused.slice(0, 7);
    render(); focusDay();
  });
  // Typing while the picker is open moves the picker too, so its Save keeps the typed date and time.
  input.addEventListener('input', () => {
    if (!popup.matches(':popover-open')) return;
    const value = withClock ? withDate ? parseDateTimeInput(input.value) : parseTimeInput(input.value) : parseDateInput(input.value);
    if (!value) return;
    if (withDate) { selected = focused = value.slice(0, 10); month = selected.slice(0, 7); }
    if (withClock) clock = value.slice(-5);
    render();
  });
  popup.addEventListener('toggle', event => {
    button.setAttribute('aria-expanded', String(event.newState === 'open'));
    if (event.newState === 'open') position();
  });
  return event => {
    if (popup.matches(':popover-open')) return popup.hidePopover();
    dates = input.hasAttribute('data-available-dates') ? JSON.parse(input.dataset.availableDates).filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day)).sort() : null;
    const value = withClock ? withDate ? parseDateTimeInput(input.value) : parseTimeInput(input.value) : parseDateInput(input.value);
    selected = withDate ? withClock ? (value || input.min || today()).slice(0, 10) : value || '' : today();
    focused = selected;
    expanded = false;
    clock = withClock && value ? value.slice(-5) : input.hasAttribute('data-default-now') ? tallinnMinute(getDemoNow()).slice(-5) : '00:00';
    month = (selected || dates?.[0] || input.min || today()).slice(0, 7);
    render(); popup.showPopover(); position();
    if (withDate) focusDay();
    else if (event.detail) popup.focus({ preventScroll: true });
    else popup.querySelector(clockField).focus();
  };
}

let installed = false;
export function installDateInputs() {
  if (installed) return;
  installed = true;
  const selector = 'input[data-calendar-date],input[data-clock-time]';
  const validate = input => {
    if (input.hasAttribute('data-clock-time')) {
      const clock = parseTimeInput(input.value);
      const error = clock === null || (!clock && input.required) ? t('Enter a valid time as HH:MM (24-hour clock).')
        : clock && input.min && clock < input.min ? t('Time must be on or after {time}.', { time: input.min })
          : clock && input.max && clock > input.max ? t('Time must be on or before {time}.', { time: input.max }) : '';
      input.setCustomValidity(error);
      return !error;
    }
    const error = dateInputError(input.value, input), pattern = dateInputPattern();
    input.setCustomValidity(error === 'format' || error === 'required' ? t('Enter a valid date as {pattern}.', { pattern })
      : error === 'min' ? t('Date must be on or after {date}.', { date: formatDateInput(input.min) })
        : error === 'max' ? t('Date must be on or before {date}.', { date: formatDateInput(input.max) }) : '');
    return !error;
  };
  const format = input => {
    if (input.hasAttribute('data-calendar-datetime')) {
      input.value = formatDateTimeInput(input.value);
      return;
    }
    const clock = input.hasAttribute('data-clock-time');
    if (validate(input)) input.value = clock ? parseTimeInput(input.value) : formatDateInput(input.value);
    input.placeholder = clock ? 'HH:MM' : dateInputPattern();
  };
  // SIM14 3I6: Enter finishes the entry without submitting its form (e.g. saving a dose).
  document.addEventListener('keydown', event => {
    const input = event.target;
    if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing || !input.matches?.(`${selector},input[data-calendar-datetime]`)) return;
    event.preventDefault();
    const previous = input.value;
    format(input);
    if (input.value !== previous) input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const addPicker = input => {
    if (input.parentElement?.classList.contains('date-time-control')) return;
    const type = input.hasAttribute('data-calendar-date') ? 'date' : input.hasAttribute('data-calendar-datetime') ? 'datetime-local' : input.hasAttribute('data-clock-time') ? 'time' : input.type;
    const wrapper = document.createElement('span'), button = document.createElement('button');
    wrapper.className = 'date-time-control';
    button.type = 'button';
    button.className = 'icon-button date-time-picker-button';
    const label = () => type === 'date' ? t('Choose date') : type === 'time' ? t('Choose time') : t('Choose date and time');
    const updateButton = () => {
      button.title = button.ariaLabel = `${label()}: ${input.getAttribute('aria-label') || ''}`;
      const disabled = input.disabled || input.readOnly;
      if (button.disabled !== disabled) button.disabled = disabled;
      const popup = wrapper.querySelector('.date-picker-popover');
      if (disabled && popup?.matches(':popover-open')) popup.hidePopover();
    };
    button.innerHTML = type === 'time'
      ? '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
      : '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18"/></svg>';
    input.before(wrapper);
    wrapper.append(input, button);
    const picker = input.type === 'text' ? document.createElement('input') : input;
    if (picker !== input) {
      picker.type = type;
      picker.dataset.nativePicker = '';
      picker.className = 'date-time-native-picker';
      picker.tabIndex = -1;
      picker.setAttribute('aria-hidden', 'true');
      picker.setAttribute('form', '');
      wrapper.append(picker);
      picker.addEventListener('input', event => event.stopPropagation());
      picker.addEventListener('change', event => {
        event.stopPropagation();
        input.value = type === 'date' ? formatDateInput(picker.value) : type === 'time' ? picker.value : formatDateTimeInput(picker.value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
    const openCalendar = input.hasAttribute('data-available-dates') || type !== 'date' ? calendarPicker(input, button, wrapper, type) : null;
    button.addEventListener('click', event => {
      if (openCalendar) return openCalendar(event);
      if (picker !== input) {
        picker.value = (type === 'date' ? parseDateInput(input.value) : type === 'time' ? parseTimeInput(input.value) : parseDateTimeInput(input.value)) || '';
        for (const attribute of ['min', 'max', 'step']) picker[attribute] = input.getAttribute(attribute) || '';
      }
      picker.showPicker();
    });
    updateButton();
    wrapper.updateDateTimePicker = updateButton;
  };
  const enhance = () => {
    for (const input of document.querySelectorAll('input[type="time"]:not([data-native-picker])')) {
      const clock = input.value;
      input.type = 'text';
      input.dataset.clockTime = '';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.value = clock;
      format(input);
    }
    for (const input of document.querySelectorAll('input[type="date"]:not([data-native-picker])')) {
      const iso = input.value;
      input.type = 'text';
      input.dataset.calendarDate = '';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.value = formatDateInput(iso);
      input.placeholder = dateInputPattern();
      validate(input);
    }
    document.querySelectorAll(`${selector},input[data-calendar-datetime],input[type="datetime-local"]:not([data-native-picker])`).forEach(addPicker);
  };
  enhance();
  new MutationObserver(changes => {
    enhance();
    for (const change of changes) {
      if (change.type !== 'attributes') continue;
      if (change.target === document.documentElement && change.attributeName === 'lang') {
        document.querySelectorAll(selector).forEach(format);
        for (const input of document.querySelectorAll('input[data-calendar-datetime]')) {
          input.placeholder = `${dateInputPattern()} ${getLanguage() === 'et' ? 'tt:mm' : 'hh:mm'}`;
          input.value = formatDateTimeInput(input.value);
        }
      }
      else if (change.target.matches(selector)) validate(change.target);
    }
    document.querySelectorAll('.date-time-control').forEach(wrapper => wrapper.updateDateTimePicker());
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['lang', 'type', 'min', 'max', 'required', 'disabled', 'readonly'] });
  document.addEventListener('input', event => {
    const input = event.target;
    if (!input.matches(selector)) return;
    // A calendar date typed in full (caret at the end) navigates at once, without waiting for the field to lose focus.
    if (validate(input) && input.matches('[data-scheduling-prefix] input[data-calendar-date]') && /\d{4}$/.test(input.value.trim()) && input.selectionStart === input.value.length) queueMicrotask(() => input.isConnected && input.dispatchEvent(new Event('change', { bubbles: true })));
  }, true);
  document.addEventListener('blur', event => { if (event.target.matches(selector)) format(event.target); }, true);
  document.addEventListener('change', event => {
    if (event.target.matches('input[data-calendar-datetime]')) return format(event.target);
    if (!event.target.matches(selector)) return;
    if (!validate(event.target)) { event.stopImmediatePropagation(); event.target.reportValidity(); return; }
    format(event.target);
  }, true);
  document.addEventListener('submit', event => {
    const inputs = [...event.target.querySelectorAll(selector)].filter(input => input.willValidate);
    const invalid = inputs.find(input => !validate(input));
    if (invalid) { event.preventDefault(); event.stopImmediatePropagation(); invalid.reportValidity(); }
    else inputs.forEach(format);
  }, true);
  document.addEventListener('reset', event => queueMicrotask(() => event.target.querySelectorAll(selector).forEach(format)), true);
  const reposition = () => document.querySelectorAll('.date-picker-popover:popover-open').forEach(popup => popup.positionDatePicker());
  window.addEventListener('resize', reposition);
  document.addEventListener('scroll', reposition, true);
}
