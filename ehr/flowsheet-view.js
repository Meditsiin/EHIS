// One source for the proportional overview, its selected values and the full table.
import { t, recordText } from './i18n.js';
import { h, decimalText, icon } from './views.js';
import { addDays, tallinnDate, tallinnTimeToISO, tests as labTests } from './model.js';
import { flowsheetColumns, flowsheetRanges } from './nursing.js';
import { resultFlag, resultReference } from './lab-results.js';

const statusClass = { Given: 'given', Skipped: 'skipped', Held: 'held', 'Not recorded': 'missed', Planned: 'planned', Rescheduled: 'planned' };
const rateLabel = (med, rate) => `${decimalText(rate)} ${t(med.medication.infusion.unit)}`;
const iso = time => new Date(time).toISOString();
const fluid = row => ['intake', 'output', 'net', 'hourlyUrine'].includes(row.id);
const signed = n => (n > 0 ? '+' : '') + decimalText(n);

function describe({ row, points, med, neighbours }, signs, span, labById) {
  const name = med ? recordText(med.name) : t(row.label);
  const test = row.id.startsWith('lab:') && row.id.slice(4), lab = labTests[test];
  const limits = signs.filter(sign => (row.id === 'bp' ? ['systolic', 'diastolic'] : [row.id]).includes(sign.id));
  const ranges = limits.filter(sign => sign.normal);
  const target = ranges.some(sign => sign.target);
  const references = lab && points.filter(p => Number.isFinite(p.value)).map(p => resultReference(test, labById?.get(p.resultId)));
  const band = lab ? references.length && references.every(([lo, hi]) => lo === references[0][0] && hi === references[0][1]) && references[0]
    : row.id !== 'bp' && ranges[0]?.normal;
  const flag = (point, component = 'value') => {
    if (!Number.isFinite(point[component])) return '';
    if (lab) return resultFlag(test, point.value, labById?.get(point.resultId));
    const sign = ranges.find(sign => (sign.id === 'diastolic' ? 'low' : 'value') === component);
    if (!sign) return '';
    return point[component] < sign.normal[0] ? 'low' : point[component] > sign.normal[1] ? 'high' : '';
  };
  // A point may carry its own warning (a pathological CTG, absent reflexes).
  const outside = p => p.warning ? t(p.warning) : [flag(p), flag(p, 'low')].map((direction, i) => {
    if (!direction) return '';
    const label = direction === 'high' ? t(target ? 'Above target' : 'Above range') : t(target ? 'Below target' : 'Below range');
    return row.id === 'bp' ? t(i ? 'Diastolic' : 'Systolic') + ' ' + label : label;
  }).filter(Boolean).join(' · ');
  const unit = lab ? lab.unit : fluid(row) ? 'mL' : limits[0]?.unit;
  const range = ranges.map(sign => [row.id === 'bp' && t(sign.id === 'diastolic' ? 'Diastolic' : 'Systolic'), sign.normal.map(decimalText).join('–')].filter(Boolean).join(' ')).join(' / ');
  const info = med ? med.medication ? [recordText(med.medication.route), med.segments.length && recordText(med.medication.dose),
    med.volume && t('{volume} mL', { volume: Math.round(med.volume) }), med.medication.status === 'Paused' && t('Paused')] : [t('Anaesthesia')]
    : [unit, fluid(row) && t('Hourly total'), range && !target && range];
  const label = med?.medication ? `<button type="button" class="source-link" data-med="${h(med.id)}">${h(name)}</button>`
    : row.id === 'spo2' ? `<span class="fs-oxygen">${h(name)}</span><span class="fs-short" title="${h(name)}">SpO₂</span>` : `<span>${h(name)}</span>`;
  const heading = `${label}<small>${h(info.filter(Boolean).join(' · '))}${target ? ` <strong class="flowsheet-target">${h(t('Target {range}', { range }))}</strong>` : ''}</small>`;
  // A segment already running on entry is visible from the edge, with its original start in the details.
  if (med) points = [...med.marks, ...med.segments.flatMap(run => [
    ...(run.stopped && Date.parse(run.to) === Date.parse(span.from) ? [] : [{ time: Date.parse(run.from) < Date.parse(span.from) ? span.from : run.from, run }]),
    ...(run.stopped && Date.parse(run.to) < Date.parse(span.exclusive) ? [{ time: run.to, run, stop: true }] : []),
  ])];
  points = points.toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const group = med ? t('Medications') : lab ? t('Lab results') : fluid(row) ? t('Fluid balance')
    : row.group === 'Treatment' ? t('Interventions') : t('Vital signs');
  return { row, points, med, neighbours, heading, name, group, band, flag, outside, cells: Map.groupBy(points, p => iso(p.time)) };
}

function valueText({ row, med }, p) {
  if (p.run) return p.stop ? t('Stopped') : rateLabel(med, p.run.rate);
  if (p.dose !== undefined) return recordText(p.dose);
  if (p.pending) return t('Result pending');
  if (p.planned) return t('Planned collection');
  if (p.event) return recordText(p.label);
  if (p.sum) return row.id === 'net' ? signed(p.value) : decimalText(p.value);
  return p.text ?? decimalText(p.value);
}

// Mark the individual component when systolic and diastolic differ.
function reading(item, point, html = false) {
  const part = (text, key) => {
    const direction = item.flag(point, key), value = html ? h(text) : text;
    if (!direction) return value;
    const mark = direction === 'high' ? '↑' : '↓';
    return html ? value + `<span class="flowsheet-flag">${mark}</span>` : value + ' ' + mark;
  };
  if (item.row.id === 'bp') return part(point.value, 'value') + '/' + part(point.low ?? '–', 'low');
  return part(valueText(item, point), 'value');
}

function detail(app, item, p) {
  if (p.sum) return [item.name, app.stamp(p.time) + '–' + app.time(p.until), valueText(item, p) + ' mL', p.partial && t('Partial hour')].filter(Boolean).join(' · ');
  if (p.run) return [item.name, rateLabel(item.med, p.run.rate), app.stamp(p.run.from), p.run.running ? t('Running') : app.stamp(p.run.to)].join(' · ');
  if (p.dose !== undefined) return [app.stamp(p.time) + (p.endTime ? ' – ' + app.stamp(p.endTime) : ''), recordText(p.dose), t(p.status), p.elsewhere,
    p.status === 'Given' && p.plannedAt && Date.parse(p.plannedAt) !== Date.parse(p.time) && t('Planned {time}', { time: app.time(p.plannedAt) })].filter(Boolean).join(' · ');
  if (p.pending) return t('Sample taken {time}', { time: app.stamp(p.time) }) + ' · ' + t(p.pending);
  return [t('{parameter} at {time}: {value}', { parameter: item.name, time: app.stamp(p.time), value: valueText(item, p) }),
    item.outside(p), p.source && recordText(p.source)].filter(Boolean).join(' · ');
}

function cellValue(app, item, p) {
  const text = p.continuation ? '' : h(valueText(item, p)), label = h(detail(app, item, p));
  if (p.partial) return `<span class="fs-partial" title="${label}">${text}<small>${h(app.time(p.time))}–${h(app.time(p.until))}</small></span>`;
  if (p.dose !== undefined) {
    const status = p.endTime ? `<span>${h(app.time(p.time))}–${h(app.time(p.endTime))}</span>` : p.status === 'Given' ? '' : `<span>${h(t(p.status))}</span>`;
    const attr = `class="dose-chip ${statusClass[p.status]}" title="${label}"`;
    return p.doseId && !p.planned ? `<button type="button" ${attr} data-dose="${h(p.doseId)}" data-dose-med="${h(p.medicationId)}" aria-label="${h(item.name)} · ${label}">${text}${status}</button>`
      : `<span ${attr}>${text}${status}</span>`;
  }
  if (p.run) return `<button type="button" class="flowsheet-run" data-infusion="${h(p.run.medicationId)}" title="${label}" aria-label="${label}">${text}</button>`;
  const flagged = item.outside(p);
  if (p.pending || p.planned || p.event) return `<span class="${p.pending ? 'flowsheet-pending' : 'flowsheet-event'}${flagged ? ' vital-flag' : ''}" title="${label}">${text}</span>`;
  const value = reading(item, p, true);
  const attr = `class="flowsheet-value${flagged ? ' vital-flag' : ''}" title="${label}"`;
  return p.vitalsId ? `<button type="button" ${attr} data-vitals-id="${h(p.vitalsId)}" aria-label="${label}">${value}</button>` : `<span ${attr}>${value}</span>`;
}

function activeRun(item, time) {
  const at = Date.parse(time);
  return item.med?.segments.find(s => Date.parse(s.from) <= at && (at < Date.parse(s.to) || s.running && at === Date.parse(s.to)));
}

// Start with a batch around the requested time. A jump to a distant reading
// should not require rendering every intervening column.
const batchSize = 24;
function table(app, rows, times, reversed, view, onTable) {
  const anchor = Date.parse(view.tableAnchor);
  const index = Number.isFinite(anchor) ? times.reduce((best, time, i) =>
    Math.abs(Date.parse(time) - anchor) < Math.abs(Date.parse(times[best]) - anchor) ? i : best, 0) : -1;
  const size = Math.min(times.length, index >= 0 ? batchSize : view.tableCount || batchSize);
  let skip = Math.min(times.length - size, index >= 0 ? Math.max(0, times.length - index - size / 2) : view.tableSkip || 0);
  const batch = (offset, count) => {
    const end = times.length - offset, start = Math.max(0, end - count);
    const columns = times.slice(start, end);
    if (reversed) columns.reverse();
    const classes = columns.map((time, i) => {
      const newer = times[reversed ? end - i : start + i + 1];
      const day = newer && tallinnDate(time) !== tallinnDate(newer) ? (reversed ? 'fs-day' : 'fs-day-end') : '';
      // Keep column widths stable when the compact filter hides a long setting.
      const wide = rows.some(item => item.cells.get(time)?.some(p => p.event));
      return day + (wide ? ' fs-wide' : '') + (time === view.cursor ? ' fs-selected-time' : '');
    });
    const header = columns.map((time, i) =>
      `<th scope="col" data-nu-time="${time}" class="${classes[i]}"><time datetime="${time}"><span>${h(app.date(time))}</span><strong>${h(app.time(time))}</strong></time></th>`).join('');
    const values = rows.map(item => columns.map((time, i) => {
      const points = item.cells.get(time) || [];
      const run = activeRun(item, time);
      const inside = points.map(p => cellValue(app, item, p)).join('') || (run ? cellValue(app, item, { run, continuation: true }) : '');
      return `<td class="${classes[i]}${run ? ' flowsheet-running' + (run.running ? ' live' : '') : ''}${inside ? '' : ' flowsheet-empty'}">${inside || '<span aria-hidden="true">–</span>'}</td>`;
    }).join(''));
    return [header, ...values];
  };
  const [header, ...values] = batch(skip, size);
  const body = rows.map(({ row, med, heading, group }, i) => {
    const title = rows[i - 1]?.group === group ? '' : `${i ? '</tbody><tbody>' : ''}<tr class="fs-group"><th scope="rowgroup">${h(group)}</th><td colspan="${size}"></td></tr>`;
    return `${title}<tr data-nu-row="${h(row.id)}"${med ? ` data-nu-med="${h(med.id)}"` : ''}><th scope="row">${heading}</th>${values[i]}</tr>`;
  }).join('');
  onTable?.(scroller => {
    let count = view.tableCount = size;
    view.tableSkip = skip;
    const distance = () => scroller.scrollWidth - scroller.clientWidth;
    const compact = scroller.closest('.flowsheet-panel').querySelector('[data-nu-compact]');
    const head = scroller.querySelector('thead tr');
    const lines = [...scroller.querySelectorAll('tr[data-nu-row]')];
    const groups = [...scroller.querySelectorAll('tr.fs-group')];
    let lastWindow;
    const filterRows = () => {
      // Ignore the part of the time grid covered by the pinned parameter column.
      const left = head.cells[0].getBoundingClientRect().right, right = scroller.getBoundingClientRect().right;
      let first = 1, end = head.cells.length;
      if (compact.checked) {
        while (first < end && head.cells[first].getBoundingClientRect().right <= left) first++;
        end = first;
        while (end < head.cells.length && head.cells[end].getBoundingClientRect().left < right) end++;
      }
      const key = [count, first, end].join(':');
      if (key === lastWindow) return;
      lastWindow = key;
      for (const line of lines) {
        let i = first;
        while (i < end && line.cells[i].classList.contains('flowsheet-empty')) i++;
        line.hidden = i === end;
      }
      for (const group of groups) {
        let row = group.nextElementSibling;
        while (row?.matches('[data-nu-row][hidden]')) row = row.nextElementSibling;
        group.hidden = !row?.hasAttribute('data-nu-row');
      }
    };
    compact.addEventListener('change', () => { view.compact = compact.checked; filterRows(); });
    // A native scrollbar can be hidden by the OS or below the viewport.
    const bar = scroller.previousElementSibling;
    const sync = () => {
      bar.hidden = !distance();
      bar.max = distance();
      bar.style.setProperty('--thumb', Math.max(32, scroller.clientWidth ** 2 / scroller.scrollWidth) + 'px');
      bar.value = scroller.scrollLeft;
    };
    const restore = () => {
      scroller.scrollLeft = reversed ? view.fromLatest : distance() - view.fromLatest;
      sync();
    };
    let drag = null;
    const load = () => {
      if (drag || count === times.length) return;
      const newer = skip > 0 && view.fromLatest <= 280;
      if (!newer && (skip + count === times.length || distance() - view.fromLatest > 280)) return;
      const amount = Math.min(batchSize, newer ? skip : times.length - skip - count);
      const before = distance();
      const targets = [head, ...lines];
      batch(newer ? skip - amount : skip + count, amount).forEach((html, i) => {
        if (reversed !== newer) targets[i].insertAdjacentHTML('beforeend', html);
        else targets[i].firstElementChild.insertAdjacentHTML('afterend', html);
      });
      view.tableCount = count += amount;
      for (const group of groups) group.cells[1].colSpan = count;
      if (newer) {
        view.tableSkip = skip -= amount;
        view.fromLatest += distance() - before;
      }
      restore();
      filterRows();
    };
    if (index >= 0) {
      const column = head.querySelector(`[data-nu-time="${times[index]}"]`).getBoundingClientRect();
      const middle = (head.cells[0].getBoundingClientRect().right + scroller.getBoundingClientRect().right) / 2;
      const left = column.left + column.width / 2 - middle;
      view.fromLatest = reversed ? left : distance() - left;
      view.tableAnchor = null;
    }
    view.fromLatest = Math.max(0, Math.min(distance(), view.fromLatest || 0));
    restore();
    load();
    filterRows();
    bar.addEventListener('input', () => { scroller.scrollLeft = bar.valueAsNumber; });
    bar.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      bar.focus({ preventScroll: true });
      // Keep the grab point fixed even when dragging from the end of a wide thumb.
      const thumb = parseFloat(bar.style.getPropertyValue('--thumb'));
      const scale = distance() / (bar.clientWidth - thumb);
      const x = event.clientX - bar.getBoundingClientRect().left;
      const left = scroller.scrollLeft / scale;
      if (x < left || x > left + thumb) scroller.scrollLeft = (x - thumb / 2) * scale;
      drag = { start: event.clientX, offset: scroller.scrollLeft, scale };
      bar.setPointerCapture(event.pointerId);
    });
    bar.addEventListener('pointermove', event => {
      if (drag && bar.hasPointerCapture(event.pointerId)) scroller.scrollLeft = drag.offset + (event.clientX - drag.start) * drag.scale;
    });
    bar.addEventListener('lostpointercapture', () => { drag = null; load(); });
    scroller.addEventListener('scroll', () => {
      view.fromLatest = reversed ? scroller.scrollLeft : distance() - scroller.scrollLeft;
      bar.value = scroller.scrollLeft;
      load();
      filterRows();
    }, { passive: true });
    const resize = new ResizeObserver(() => {
      if (!scroller.isConnected) return;
      sync();
      load();
      filterRows();
    });
    resize.observe(scroller);
  });
  return `<input type="range" class="fs-scrollbar" min="0" value="0" aria-label="${h(t('Scroll through readings'))}" title="${h(t('Drag or use Shift + mouse wheel'))}"><div class="table-scroll flowsheet-scroll" tabindex="0" role="region" aria-label="${h(t('Observation readings'))}"><table class="flowsheet"><thead><tr><th scope="col">${h(t('Parameter'))}</th>${header}</tr></thead><tbody>${body}</tbody></table></div>`;
}

// Keep an explicit selection while it is visible. After browsing elsewhere,
// use the middle of the visible time columns as the new overview anchor.
export function tableFocus(scroller, view) {
  const head = scroller.querySelector('thead tr');
  const left = head.cells[0].getBoundingClientRect().right, right = scroller.getBoundingClientRect().right;
  let anchor = null, distance = Infinity;
  for (const cell of head.querySelectorAll('[data-nu-time]')) {
    const box = cell.getBoundingClientRect();
    if (box.left >= right) break;
    if (box.right <= left) continue;
    if (cell.dataset.nuTime === view.cursor) return view.cursor;
    const delta = Math.abs(box.left + box.right - left - right);
    if (delta < distance) { anchor = cell.dataset.nuTime; distance = delta; }
  }
  return view.tableSkip || view.fromLatest > 1 ? anchor : null;
}

// Percentage coordinates keep marks round and text readable at all widths.
// Only the connecting lines use a scaled coordinate system.
function timeline(app, span, end, selected, now, ahead, reversed) {
  const start = Date.parse(span.from), length = Math.max(1, Date.parse(end) - start);
  // One signed scale for both drawing and converting a pointer back to a timestamp.
  const origin = reversed ? Date.parse(end) : start, duration = reversed ? -length : length;
  const project = time => (Date.parse(time) - origin) * 100 / duration;
  const x = time => Math.max(0, Math.min(100, project(time)));
  const at = time => x(time).toFixed(4) + '%';
  const line = (time, css) => `<line x1="${at(time)}" x2="${at(time)}" y1="0" y2="100%" class="${css}"/>`;
  const interval = (from, to) => `x="${Math.min(x(from), x(to))}%" width="${Math.abs(x(to) - x(from))}%"`;
  const future = ahead ? `<rect ${interval(now, end)} height="100%" class="fs-future"/>` : '';
  let grid = future, labels = '';
  const tick = (time, css, text) => {
    const anchor = x(time) < 16 ? 'start' : x(time) > 84 ? 'end' : 'middle';
    labels += `<text x="${at(time)}" y="19" text-anchor="${anchor}" class="${css}">${h(text)}</text>`;
  };
  const days = [];
  for (let date = addDays(tallinnDate(start), 1); date <= tallinnDate(end); date = addDays(date, 1)) {
    const time = tallinnTimeToISO(date + 'T00:00');
    days.push(time);
  }
  const long = length > 48 * 3600000;
  const intervals = ahead ? (length > 12 * 3600000 ? 7 : 5) : 6;
  const ticks = long ? days.filter((_, i) => !(i % Math.ceil(days.length / 8))) : Array.from({ length: intervals - 1 }, (_, i) => iso(start + (i + 1) * length / intervals));
  if (!long) for (const day of days) grid += line(day, 'fs-midnight');
  const label = time => long ? app.date(time) : app.time(time);
  for (const edge of reversed ? [end, span.from] : [span.from, end]) {
    tick(edge, 'fs-edge', label(edge));
    tick(edge, 'fs-date', long ? app.time(edge) : app.date(edge));
  }
  ticks.forEach((time, i) => {
    grid += line(time, long ? 'fs-midnight' : 'fs-grid');
    if (x(time) > 12 && x(time) < 88) tick(time, i % 2 ? 'fs-major' : 'fs-minor', label(time));
  });
  if (ahead) {
    const current = t('Current time') + ' ' + app.time(now);
    tick(now, 'fs-current-label', current);
    tick(iso(start + length / 2), 'fs-current-label fs-mobile-current', current);
  }
  const axis = `<svg class="fs-axis${ahead ? ' fs-extended' : ''}" role="img" aria-label="${h(t('Time axis'))}">${future}${labels}</svg>`;
  const marker = (ahead ? line(now, 'flowsheet-now') : '') + (selected ? line(selected, 'fs-cursor') : '');
  return { x, project, at, interval, axis, grid, marker, origin, duration, reversed, days, line };
}

function track(app, item, layout, selected) {
  const { points, med, band } = item, { x, at, grid, marker } = layout;
  const values = points.filter(p => typeof p.value === 'number');
  const series = key => {
    const set = values.filter(p => Number.isFinite(p[key]));
    const { before, after } = item.neighbours?.[key] || {};
    if (before) set.unshift(before);
    if (after) set.push(after);
    return set;
  };
  const traces = { value: series('value'), low: series('low') };
  const numbers = [...traces.value.map(p => p.value), ...traces.low.map(p => p.low)];
  const totals = fluid(item.row);
  if (totals) numbers.push(0);
  const min = Math.min(...numbers, band?.[0] ?? Infinity), max = Math.max(...numbers, band?.[1] ?? -Infinity);
  // Reserve the top of each trace for inline values.
  const y = n => min === max ? 62 : 87 - (n - min) * 46 / (max - min);
  const normal = band && values.length ? `<rect width="100%" y="${y(band[1])}%" height="${y(band[0]) - y(band[1])}%" class="nursing-band"/>` : '';
  const curve = key => {
    if (totals) return '';
    const set = traces[key];
    if (!set.length) return '';
    // Clip the segment at the edge, preserving the slope to the real sample.
    const coords = set.map(p => `${layout.project(p.time).toFixed(4)},${y(p[key]).toFixed(2)}`).join(' ');
    return `<svg width="100%" height="100%" overflow="hidden" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline class="fs-${key}" fill="none" vector-effect="non-scaling-stroke" points="${coords}"/></svg>`;
  };
  const runs = (med?.segments || []).filter(run => x(run.to) !== x(run.from)).map(run => {
    return `<rect ${layout.interval(run.from, run.to)} y="65%" height="6" rx="2" class="flowsheet-bar${run.running ? ' live' : ''}"><title>${h(detail(app, item, { run }))}</title></rect>`;
  }).join('');
  const marks = points.map(p => {
    const pos = at(p.time), title = `<title>${h(detail(app, item, p))}</title>`;
    const css = p.pending ? 'pending' : p.planned ? 'planned' : p.status ? statusClass[p.status] : p.event ? 'event' : 'reading';
    const picked = iso(p.time) === selected;
    if (p.run) return `<line x1="${pos}" x2="${pos}" y1="58%" y2="88%" class="fs-run-boundary">${title}</line>`;
    if (p.sum) {
      const top = Math.min(y(p.value), y(0)), height = Math.abs(y(p.value) - y(0));
      return `<rect ${layout.interval(p.time, p.until)} y="${top}%" height="${Math.max(4, height)}%" class="fs-total${p.partial ? ' partial' : ''}">${title}</rect>`;
    }
    if (['missed', 'skipped', 'held'].includes(css)) {
      const symbol = { missed: '!', skipped: '×', held: 'Ⅱ' }[css];
      return `<text x="${pos}" y="62%" class="fs-exception ${css}" text-anchor="middle">${symbol}${title}</text>`;
    }
    const point = Number.isFinite(p.value) ? ` data-nu-point="${iso(p.time)}"` : '';
    const dot = (cy, radius, cls) => `<circle cx="${pos}" cy="${cy}%" r="${radius}" class="flowsheet-dot ${cls}"${point}>${title}</circle>`;
    if (p.endTime) return `<line class="fs-short-run" x1="${pos}" x2="${at(p.endTime)}" y1="50%" y2="50%">${title}</line>` + dot(50, 4, css);
    if (!Number.isFinite(p.value)) return dot(50, picked ? 6 : 4.5, p.warning ? 'flagged' : css);
    return dot(y(p.value), picked ? 4 : 2.8, item.flag(p, 'value') || p.warning ? 'flagged' : css) + (Number.isFinite(p.low) ? dot(y(p.low), picked ? 4 : 2.8, item.flag(p, 'low') ? 'low flagged' : 'low') : '');
  }).join('');
  // Keep the dots and hover details for every sample. On a stable trace,
  // repeat a reference value only after a third of the visible time span.
  let lastReference = -Infinity;
  const labels = points.map((p, i) => {
    if (item.cells.get(iso(p.time)).length > 1) return '';
    const flagged = item.outside(p) || p.status === 'Not recorded';
    const picked = iso(p.time) === selected;
    const previous = points[i - 1];
    if (Number.isFinite(p.value) && !p.sum) {
      if (!flagged && !picked && previous?.value === p.value && previous.low === p.low &&
        !item.outside(previous) && Date.parse(p.time) - lastReference < Math.abs(layout.duration) / 3) return '';
      lastReference = Date.parse(p.time);
    }
    const text = p.dose !== undefined ? (points.length === 1 ? app.time(p.time) : app.time(p.time) + ' · ' + valueText(item, p))
      : p.pending || p.planned || p.event ? app.time(p.time) : reading(item, p);
    const pos = p.sum ? (x(p.time) + x(p.until)) / 2 : x(p.time);
    const anchor = pos < 12 ? 'start' : pos > 88 ? 'end' : 'middle';
    return `<text x="${pos}%" y="13" text-anchor="${anchor}" class="fs-readout${flagged ? ' flagged' : ''}${picked ? ' selected' : ''}">${h(text)}</text>`;
  });
  if (layout.reversed) labels.reverse();
  return `<svg class="nursing-spark" data-nu-track="${[...item.cells.keys()].map(Date.parse).join(',')}" ${med ? `data-nu-med="${h(med.id)}"` : ''} role="img" aria-label="${h(item.name)}">${normal}${grid}${curve('value')}${curve('low')}${runs}${marker}${marks}${labels.join('')}</svg>`;
}

// The same timeline can be a narrow phone column or a full desktop chart.
// Measure in the rendered font and keep labels clear of adjacent readings.
export function fitFlowsheetLabels(overview) {
  const duration = Math.abs(Number(overview.dataset.bufferDuration || overview.dataset.duration));
  const zoomable = overview.hasAttribute('data-zoomable');
  for (const track of overview.querySelectorAll('svg[data-nu-track]')) {
    const width = track.clientWidth;
    const boxes = [...track.querySelectorAll('.fs-readout')].map(label => {
      const { x, width } = label.getBBox();
      const priority = label.classList.contains('selected') ? 2 : label.classList.contains('flagged') ? 1 : 0;
      return { label, priority, left: x, right: x + width };
    });
    const visible = [];
    for (const box of boxes.sort((a, b) => b.priority - a.priority)) {
      const fits = box.left >= -1 && box.right <= width + 1 &&
        visible.every(other => other.right + 6 <= box.left || box.right + 6 <= other.left);
      box.label.style.visibility = fits ? 'visible' : 'hidden';
      if (fits) visible.push(box);
    }
    if (!zoomable) continue;
    // Measure distinct instants so the two components of a blood pressure
    // reading never trigger zoom by themselves.
    const times = track.dataset.nuTrack.split(',').map(Number);
    const dense = new Set(times.filter((time, i) =>
      (time - times[i - 1]) * width < 8 * duration || (times[i + 1] - time) * width < 8 * duration));
    for (const dot of track.querySelectorAll('[data-nu-point]')) {
      const zoom = dense.has(Date.parse(dot.dataset.nuPoint));
      if (dot.classList.contains('fs-zoom') === zoom) continue;
      dot.classList.toggle('fs-zoom', zoom);
      const title = dot.querySelector('title');
      title.dataset.detail ??= title.textContent;
      title.textContent = title.dataset.detail + (zoom ? ' · ' + t('Zoom to one hour') : '');
    }
  }
}

function latestValue(app, item) {
  const { points, med } = item;
  const latest = points.findLast(p => !p.planned && !p.pending), next = points.find(p => p.planned);
  const pending = points.filter(p => p.pending).map(p => `<small class="fs-waiting">${h(t('Result pending'))} · ${h(app.stamp(p.time))}</small>`).join('');
  const planned = next ? `<small class="fs-next">${h(med ? t('Planned {time}', { time: app.stamp(next.time) }) + ' · ' + valueText(item, next) : t('Planned collection') + ' · ' + app.stamp(next.time))}</small>` : '';
  if (!latest) return pending + planned;
  const time = latest.run && !latest.stop ? latest.run.from : latest.time;
  const status = latest.status ? t(latest.status) : latest.run?.running && !latest.stop ? t('Running') : '';
  const alert = item.outside(latest) || latest.status === 'Not recorded';
  const value = reading(item, latest, true);
  const until = latest.endTime || latest.until;
  const period = app.stamp(time) + (until ? '–' + (tallinnDate(until) === tallinnDate(time) ? app.time(until) : app.stamp(until)) : '');
  const attr = latest.run ? `data-infusion="${h(latest.run.medicationId)}"` : latest.vitalsId ? `data-vitals-id="${h(latest.vitalsId)}"` : latest.doseId ? `data-dose="${h(latest.doseId)}" data-dose-med="${h(latest.medicationId)}"` : '';
  const title = h(detail(app, item, latest));
  const main = attr ? `<button type="button" class="source-link" ${attr} title="${title}">${value}</button>` : `<strong title="${title}">${value}</strong>`;
  return `<span class="${alert ? 'fs-alert' : ''}">${main}<small>${h([status, latest.partial && t('Partial hour'), period, latest.elsewhere].filter(Boolean).join(' · '))}</small></span>${pending}${planned}`;
}

function selectedValue(app, item, time) {
  const points = item.cells.get(time);
  if (points) return points.map(p => cellValue(app, item, p)).join('');
  const run = activeRun(item, time);
  return run ? cellValue(app, item, { run }) : '<span class="muted">–</span>';
}

// During a swipe the traces are wider than the viewport. Only translate them,
// redraw the time scale and update values whose latest reading has changed.
function bindPan(preview, app, rows, times, layout, panel) {
  const chart = panel.querySelector('.fs-overview');
  const axis = chart.querySelector('.fs-inspect');
  const lanes = [...chart.querySelectorAll('[data-nu-row]')];
  const groups = [...chart.querySelectorAll('.fs-group')];
  const previous = [];
  chart.dataset.bufferDuration = layout.duration;
  return span => {
    const visible = timeline(app, span, span.to, null, null, false, layout.reversed);
    chart.dataset.origin = visible.origin;
    chart.dataset.duration = visible.duration;
    chart.style.setProperty('--fs-width', (layout.duration / visible.duration * 100) + '%');
    chart.style.setProperty('--fs-shift', ((layout.origin - visible.origin) / layout.duration * 100) + '%');
    axis.innerHTML = visible.axis;
    const start = Date.parse(span.from), end = Date.parse(span.exclusive);
    const inView = time => Date.parse(time) >= start && Date.parse(time) < end;
    const instants = times.filter(inView);
    axis.dataset.nuTrack = instants.map(Date.parse).join(',');
    axis.dataset.nuCursor = instants.at(-1) || '';
    axis.disabled = !instants.length;
    // At most two clock hours are clipped by the moving window. Recompute
    // just those totals, once per interval across all three balance rows.
    const edges = new Map();
    const clipped = (point, id) => {
      const from = Math.max(start, Date.parse(point.time)), to = Math.min(end, Date.parse(point.until));
      if (from >= to) return null;
      if (from === Date.parse(point.time) && to === Date.parse(point.until)) return point;
      if (!edges.has(from)) edges.set(from, preview.balance(iso(from), iso(to)));
      const balance = edges.get(from);
      return balance && { ...point, time: balance.time, until: balance.until, partial: true, value: balance[id] };
    };
    rows.forEach((item, i) => {
      const lane = lanes[i];
      const sums = fluid(item.row);
      const points = sums ? item.points.map(p => clipped(p, item.row.id)).filter(Boolean)
        : item.points.filter(p => inView(p.time) || p.run && !p.stop && Date.parse(p.time) < end && Date.parse(p.run.to) > start);
      const last = points.at(-1);
      if (previous[i] && previous[i].last === last && previous[i].first === points[0]) return;
      previous[i] = { last, first: points[0] };
      lane.hidden = !last;
      if (!last) return;
      if (sums) {
        const row = { ...item, points, cells: Map.groupBy(points, p => p.time) };
        lane.querySelector('.fs-plot').innerHTML = track(app, row, layout, null);
      }
      const value = lane.querySelector('.fs-last');
      const support = lane.querySelector('.fs-support');
      if (support) {
        support.textContent = valueText(item, last);
        value.textContent = app.stamp(last.time);
      } else {
        value.innerHTML = latestValue(app, { ...item, points });
      }
    });
    for (const group of groups) {
      let row = group.nextElementSibling;
      while (row?.hidden && row.hasAttribute('data-nu-row')) row = row.nextElementSibling;
      group.hidden = !row?.hasAttribute('data-nu-row');
    }
  };
}

function overview(app, rows, times, span, end, view, now, ahead, reversed, preview) {
  const selected = times.includes(view.cursor) ? view.cursor : null;
  const index = selected ? times.indexOf(selected) : times.findLastIndex(time => Date.parse(time) <= Date.parse(span.to));
  const layout = timeline(app, span, end, selected, now, ahead, reversed);
  if (preview) {
    layout.grid = layout.days.map(day => layout.line(day, 'fs-midnight')).join('');
    preview.bind = panel => bindPan(preview, app, rows, times, layout, panel);
  }
  const lanes = rows.map((item, i) => {
    // Let long ventilation settings use the width of the row instead of wrapping one word per line.
    const support = item.row.id === 'respiratory' && (selected ? item.cells.get(selected) : [item.points.at(-1)]);
    const value = support ? h(app.stamp(support[0].time)) : selected ? selectedValue(app, item, selected) : latestValue(app, item);
    const group = rows[i - 1]?.group === item.group ? '' : `<h3 class="fs-group">${h(item.group)}</h3>`;
    return `${group}<div class="fs-lane" data-nu-row="${h(item.row.id)}">
      <div class="fs-name">${item.heading}</div><div class="fs-last${selected ? ' fs-inspecting' : ''}">${value}</div>
      <div class="fs-plot">${track(app, item, layout, selected)}</div>
      ${support ? support.map(p => `<div class="fs-support">${h(valueText(item, p))}</div>`).join('') : ''}</div>`;
  }).join('');
  const step = side => {
    const direction = reversed ? -side : side;
    const label = direction < 0 ? 'Previous event' : 'Next event';
    const time = times[!selected && direction < 0 ? index : index + direction];
    return `<button class="secondary-button fs-step" data-nu-step="${direction}" data-nu-cursor="${time || ''}" ${!time ? 'disabled' : ''} aria-label="${h(t(label))}" title="${h(t(label))}">${icon('chevronDown', side < 0 ? 'fs-left' : 'fs-right')}</button>`;
  };
  const clear = selected ? `<button class="text-button fs-step" data-nu-cursor="" title="${h(t('Show latest values'))}" aria-label="${h(t('Show latest values'))}">${icon('close')}</button>` : '';
  const statuses = new Set(rows.flatMap(item => item.points.map(p => p.status)));
  const exceptions = [['Not recorded', '!'], ['Skipped', '×'], ['Held', 'Ⅱ']].filter(([key]) => statuses.has(key)).map(([key, symbol]) => `<span>${symbol} ${h(t(key))}</span>`);
  if (ahead) exceptions.push(`<span>○ ${h(t('Planned'))}</span>`);
  const latest = view.offset < 0 || Date.parse(span.to) < Date.parse(now) ? t('Last in period') : t('Latest value');
  return `<div class="fs-overview" data-origin="${layout.origin}" data-duration="${layout.duration}"${view.range !== '1h' && Math.abs(layout.duration) > 3600000 ? ' data-zoomable' : ''}>
    <div class="fs-lane fs-head">
      ${selected ? `<div class="fs-select">${step(-1)}${step(1)}${clear}</div>` : `<span class="fs-name">${h(t('Parameter'))}</span>`}
      <output class="fs-last${selected ? ' fs-inspecting' : ''}" aria-live="polite">${selected ? `${h(t('Selected time'))}<strong>${h(app.stamp(selected))}</strong>` : h(latest)}</output>
      <button type="button" class="fs-plot fs-inspect" data-nu-cursor="${times[Math.max(0, index)]}" data-nu-track="${times.map(Date.parse).join(',')}" aria-label="${h(t('Inspect a time'))}" title="${h(t('Inspect a time'))}">${layout.axis}</button></div>
    ${lanes}</div>
    ${exceptions.length ? `<div class="fs-legend">${exceptions.join('')}</div>` : ''}`;
}

export function flowsheetPanel({ app, view, span, now, plannedUntil, canPlan, data, signs, actions, review = '', reversed = true, onTable, preview }) {
  const overviewMode = view.mode === 'graph';
  const empty = data.filter(item => !item.med && !item.points.length);
  // Infusion volume belongs to the exact period, never the overscan buffer.
  const rows = data.filter(item => item.med || item.points.length).map(item => {
    if (preview && item.med?.volume) item = { ...item, med: { ...item.med, volume: 0 } };
    return describe(item, signs, span, app.state.labById);
  });
  const times = flowsheetColumns(rows.flatMap(item => item.points), span.from, plannedUntil ? iso(Date.parse(plannedUntil) + 1) : span.exclusive);
  const ranges = { '1h': ['1 h', '1 hour'], '6h': ['6 h', '6 hours'], '24h': ['24 h', '24 hours'], '72h': ['3 d', '3 days'], '7d': ['7 d', '7 days'], encounter: ['Encounter', 'Whole encounter'] };
  const shift = side => {
    if (view.range === 'encounter') return '';
    const direction = reversed ? -side : side;
    const label = h(t(direction < 0 ? 'Earlier' : 'Later'));
    return `<button class="secondary-button fs-step" data-nu-shift="${direction}" ${(direction > 0 ? view.offset >= 0 : view.offset <= view.firstOffset) ? 'disabled' : ''} aria-label="${label}" title="${label}">${icon('chevronDown', side < 0 ? 'fs-left' : 'fs-right')}</button>`;
  };
  const nav = overviewMode ? `<div class="fs-time-controls"><div class="fs-navigation">${shift(-1)}
    <div class="segmented fs-ranges" aria-label="${h(t('Time range'))}">${[...Object.keys(flowsheetRanges), 'encounter'].map(id => `<button data-nu-range="${id}" aria-label="${h(t(ranges[id][1]))}" aria-pressed="${view.range === id}">${h(t(ranges[id][0]))}</button>`).join('')}</div>
    ${shift(1)}</div>
    ${view.offset < 0 ? `<button class="text-button" data-nu-shift="0">${h(t('Current time'))}</button>` : ''}
    ${canPlan ? `<button class="secondary-button fs-ahead" data-nu-plan-ahead aria-pressed="${Boolean(plannedUntil)}">${h(t('Next 4 h'))}</button>` : ''}</div>` : '';
  const controls = `<div class="flowsheet-controls">
    <div class="segmented" aria-label="${h(t('Display'))}">${[['graph', 'Overview'], ['table', 'Table']].map(([id, label]) => `<button data-nu-mode="${id}" aria-pressed="${view.mode === id}">${h(t(label))}</button>`).join('')}</div>
    ${nav}
    ${!overviewMode && times.length ? `<label class="fs-compact"><input type="checkbox" data-nu-compact ${view.compact !== false ? 'checked' : ''}>${h(t('Hide empty rows'))}</label>` : ''}
    <div class="row flowsheet-actions">${actions}</div></div>`;
  if (preview && !times.length) preview.bind = panel => {
    const period = panel.querySelector('.fs-empty span');
    return visible => { period.textContent = app.stamp(visible.from) + ' – ' + app.stamp(visible.to); };
  };
  const content = !times.length ? `<div class="empty fs-empty"><span>${h(app.stamp(span.from))} – ${h(app.stamp(plannedUntil || span.to))}</span><p>${h(t('No readings in this period.'))}</p></div>`
    : overviewMode ? overview(app, rows, times, span, plannedUntil || span.to, view, now, Boolean(plannedUntil), reversed, preview) : table(app, rows, times, reversed, view, onTable);
  const hidden = empty.length ? `<details class="fs-hidden"><summary>${icon('chevronDown')}${h(t('Parameters without data'))} (${empty.length})</summary><p>${empty.map(({ row }) => h(t(row.label))).join(' · ')}</p></details>` : '';
  return `<section class="panel flowsheet-panel" aria-label="${h(t('Flowsheet'))}">${controls}${review}${content}${hidden}</section>`;
}

export function nearestReading(track, clientX) {
  const box = track.closest('.fs-plot').getBoundingClientRect(), { origin, duration } = track.closest('.fs-overview').dataset;
  const at = Number(origin) + (clientX - box.left) * Number(duration) / box.width;
  const times = track.dataset.nuTrack.split(',').map(Number);
  return iso(times.reduce((a, b) => Math.abs(a - at) <= Math.abs(b - at) ? a : b));
}
