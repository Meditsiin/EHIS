import { t, recordText, localeTag } from './i18n.js';
import { addDays, tallinnDate, tallinnMinute } from './model.js';
import { h, r, icon } from './views.js';

const normalize = text => text.toLocaleLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
const dateLabel = (day, options) => new Intl.DateTimeFormat(localeTag(), { timeZone: 'Europe/Tallinn', ...options }).format(new Date(day + 'T12:00Z'));

// Group once when availability arrives. Typing only filters locations and
// clock ranges, and only the selected location's slots become radio controls.
export function availabilityIndex(slots) {
  const rooms = new Map(), times = new Map();
  for (const slot of slots) {
    if (!rooms.has(slot.room)) rooms.set(slot.room, { room: slot.room, query: normalize(recordText(slot.room) + ' ' + slot.room), times: [] });
    if (!times.has(slot.start)) times.set(slot.start, tallinnMinute(slot.start));
    const local = times.get(slot.start);
    rooms.get(slot.room).times.push({ day: local.slice(0, 10), time: local.slice(11), slot });
  }
  return [...rooms.values()];
}

export function availabilityDays(index, search, period) {
  const terms = normalize(search).split(/\s+/), days = new Map();
  for (const { room, query, times } of index) {
    if (!terms.every(term => query.includes(term))) continue;
    for (const item of times) {
      if (period === 'am' && item.time >= '12:00' || period === 'pm' && item.time < '12:00') continue;
      if (!days.has(item.day)) days.set(item.day, new Map());
      const sites = days.get(item.day);
      if (!sites.has(room)) sites.set(room, []);
      sites.get(room).push(item);
    }
  }
  return days;
}

export function mountAvailabilityPicker(host, { slots, from, through, current, previous, next }) {
  const index = availabilityIndex(slots), dates = [];
  for (let day = from; day <= through; day = addDays(day, 1)) dates.push(day);
  let selected = current && tallinnDate(current.start), open = current?.room, page = 0;
  let hour;
  const imaging = !!current?.hospitalId;
  const submit = current ? 'Confirm new time' : 'Book dialysis session';
  host.innerHTML = `<div class="hd-picker">
    <div class="hd-filters"><label class="field">${h(t(imaging ? 'Performing hospital' : 'Dialysis location'))}
      <input type="search" data-hd-search placeholder="${h(t(imaging ? 'Hospital name' : 'City, centre or station'))}" autocomplete="off"/></label>
      <label class="field">${h(t('Start time'))}<span class="select-wrap"><select data-hd-period>
        <option value="">${h(t('Any time'))}</option><option value="am">${h(t('Before noon'))}</option><option value="pm">${h(t('From noon'))}</option>
      </select></span></label></div>
    <div data-hd-week></div><div data-hd-results></div></div>`;
  const search = host.querySelector('[data-hd-search]'), period = host.querySelector('[data-hd-period]');
  const week = host.querySelector('[data-hd-week]'), results = host.querySelector('[data-hd-results]');
  let days;
  function paintWeek() {
    const start = Math.max(0, Math.floor(dates.indexOf(selected) / 7) * 7);
    const arrow = (delta, edge) => {
      const first = start + delta, within = first >= 0 && first < dates.length;
      const title = delta < 0 ? 'Previous week' : 'Next week';
      return `<button type="button" class="text-button" aria-label="${h(t(title))}" ${within ? 'data-hd-day="' + dates[first] + '"' : edge ? 'data-time-page="' + edge + '"' : 'disabled'}>${delta < 0 ? '‹' : '›'}</button>`;
    };
    week.innerHTML = `<div class="hd-week-nav">${arrow(-7, previous)}<strong>${dateLabel(selected, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</strong>${arrow(7, next)}</div>
      <div class="hd-days">${dates.slice(start, start + 7).map(day => {
        const count = days.get(day)?.size || 0;
        const label = dateLabel(day, { weekday: 'short', day: 'numeric', month: 'short' });
        return `<button type="button" data-hd-day="${day}" aria-pressed="${selected === day}" aria-label="${h(label + ' · ' + t('Locations: {count}', { count }))}" ${count ? '' : 'disabled'}>
          <small>${dateLabel(day, { weekday: 'short' })}</small><strong>${Number(day.slice(-2))}</strong><small>${count ? icon('location') + count : '–'}</small></button>`;
      }).join('')}</div>`;
  }
  function timeChoices(room, entries) {
    // Imaging calendars allow a start every five minutes. Keep every start
    // reachable without rendering a day's worth of overlapping intervals.
    const groups = Map.groupBy(entries, entry => entry.time.slice(0, 2));
    const grouped = entries.length > 12;
    if (!groups.has(hour)) hour = entries[0].time.slice(0, 2);
    const visible = grouped ? groups.get(hour) : entries;
    const hours = grouped ? `<div class="portal-row hd-hours">${[...groups.keys()].map(key =>
      `<button type="button" class="text-button" data-hd-hour="${key}" aria-pressed="${key === hour}">${key}:00</button>`).join('')}</div>` : '';
    const transfer = imaging && room !== current.room;
    return `${hours}<div class="reservation-times portal-row">${visible.map(({ slot, time }) => {
      const value = current ? slot : [slot.templateId, slot.start];
      const end = slot.end || new Date(Date.parse(slot.start) + Date.parse(current.end) - Date.parse(current.start)).toISOString();
      return `<label><input type="radio" name="slot" required aria-label="${h(recordText(room) + ' · ' + time)}" value="${h(JSON.stringify(value))}"/><span>${time}–${tallinnMinute(end).slice(11)}</span></label>`;
    }).join('')}</div>
    ${transfer ? `<p>${h(t('Your examination order will be sent to {hospital}.', { hospital: recordText(room) }))}</p>` : ''}
    <button type="submit" class="primary-button" disabled>${h(t(transfer ? 'Confirm hospital change' : submit))}</button>`;
  }
  function paintLocations() {
    const sites = days.get(selected) || new Map();
    const names = [...sites.keys()].sort((a, b) => Number(b === current?.room) - Number(a === current?.room) || recordText(a).localeCompare(recordText(b), localeTag(), { numeric: true }));
    if (names.length === 1) open = names[0];
    const limit = 6;
    if (open && names.includes(open)) page = Math.floor(names.indexOf(open) / limit);
    const visible = names.slice(page * limit, (page + 1) * limit);
    const label = t('Locations: {count}', { count: names.length });
    results.innerHTML = `<div class="hd-list-head"><strong role="status">${h(label)}</strong>
      ${names.length > limit ? `<div class="portal-row">
        <button type="button" class="text-button" data-hd-page="-1" ${page ? '' : 'disabled'} aria-label="${h(t('Previous locations'))}">‹</button>
        <span>${page * limit + 1}–${page * limit + visible.length}</span>
        <button type="button" class="text-button" data-hd-page="1" ${(page + 1) * limit < names.length ? '' : 'disabled'} aria-label="${h(t('More locations'))}">›</button></div>` : ''}</div>
      ${visible.map(room => {
        const entries = sites.get(room);
        const summary = imaging ? (entries.length === 1 ? entries[0].time : entries[0].time + '–' + entries.at(-1).time)
          : t('{count} times', { count: entries.length });
        return `<div class="hd-site"><button type="button" data-hd-room="${h(room)}" aria-expanded="${open === room}">
          <strong>${r(room)}</strong><span>${h(summary)}</span>${icon('chevronDown')}</button>
          ${open === room ? timeChoices(room, entries) : ''}</div>`;
      }).join('') || `<p class="muted">${h(t('No times match. Try another location, date or start time.'))}</p>`}`;
  }
  function filter() {
    days = availabilityDays(index, search.value, period.value);
    if (!days.has(selected)) selected = dates.find(day => days.has(day)) || selected || dates[0];
    page = 0;
    open = current?.room;
    paintWeek();
    paintLocations();
  }
  const picker = host.querySelector('.hd-picker');
  search.addEventListener('input', filter);
  search.addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); });
  period.addEventListener('change', filter);
  picker.addEventListener('change', event => {
    if (event.target.name === 'slot') results.querySelector('[type="submit"]').disabled = false;
  });
  picker.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { hdDay, hdRoom, hdPage, hdHour } = button.dataset;
    if (hdHour) {
      hour = hdHour;
      paintLocations();
      results.querySelector('[data-hd-hour][aria-pressed="true"]').focus({ preventScroll: true });
    } else if (hdDay) {
      const start = Math.floor(dates.indexOf(hdDay) / 7) * 7;
      selected = days.has(hdDay) ? hdDay : dates.slice(start, start + 7).find(day => days.has(day)) || hdDay;
      page = 0;
      paintWeek();
      paintLocations();
      week.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    } else if (hdRoom || hdPage) {
      if (hdPage) page += Number(hdPage);
      open = hdRoom && hdRoom !== open ? hdRoom : null;
      paintLocations();
      const target = hdRoom ? [...results.querySelectorAll('[data-hd-room]')].find(item => item.dataset.hdRoom === hdRoom) : results.querySelector('[data-hd-room]');
      target?.focus({ preventScroll: true });
    }
  });
  filter();
}
