import { t } from './i18n.js';
import { h } from './views.js';
import { addDays, tallinnDate } from './model.js';
import { blockedHours, openingHours, studyOccupancy, studyResource } from './orders.js';

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
const asMinutes = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const pad = number => String(number).padStart(2, '0');
const label = minute => `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;

export function studyGrid({ prefix, day, study, book, machineId, exceptId, choices, selected }) {
  const resource = studyResource(study, book.config, machineId);
  const gap = Number(resource?.gap || 0);
  const toMinute = at => tallinnDate(at) < day ? 0 : tallinnDate(at) > day ? 1440 : asMinutes(clock.format(at));
  const periods = rows => rows.map(row => ({ from: asMinutes(row.from), to: asMinutes(row.to) }));
  const open = periods(openingHours(study, day, book.slots, machineId));
  const blocked = periods(blockedHours(study, day, book.slots, machineId));
  const busy = [], buffers = [];
  const previous = addDays(day, -1), next = addDays(day, 1);
  for (const { id, start, minutes } of studyOccupancy(study, book, exceptId, machineId)) {
    const end = start + minutes * 60000;
    if (tallinnDate(end) < previous || tallinnDate(start) > next) continue;
    if (tallinnDate(start) <= day && tallinnDate(end) >= day) busy.push({ id, from: toMinute(start), to: toMinute(end) });
    if (gap) buffers.push({ from: toMinute(start - gap * 60000), to: toMinute(end + gap * 60000) });
  }
  const spans = [...open, ...blocked, ...busy].filter(row => row.from < row.to);
  if (!spans.length) return '';
  const starts = new Map(choices.map(choice => [toMinute(Date.parse(choice.at)), choice]));
  const first = Math.floor(Math.min(...spans.map(row => row.from)) / 60);
  const last = Math.ceil(Math.max(...spans.map(row => row.to)) / 60);
  const columns = Array.from({ length: 12 }, (_, i) => i * 5);
  const count = Math.ceil(study.minutes / 5);
  const selectedMinute = selected ? toMinute(Date.parse(selected)) : -Infinity;
  const labels = { free: t('Available start'), booked: t('Booked'), blocked: t('Blocked period'), gap: t('Minimum gap'), closed: t('Unavailable'), chosen: t('Selected time') };
  const cell = minute => {
    const choice = starts.get(minute);
    const overlaps = row => minute < row.to && row.from < minute + 5;
    const booking = busy.find(overlaps);
    const kind = choice ? 'free' : booking ? 'booked' : blocked.some(overlaps) ? 'blocked' : buffers.some(overlaps) ? 'gap' : 'closed';
    const chosen = minute >= selectedMinute && minute < selectedMinute + study.minutes;
    const attrs = `class="study-square ${kind}${chosen ? ' in-range' : ''}" data-minute="${minute}"`;
    if (!choice) {
      const title = `${label(minute)} · ${labels[kind]}`;
      return `<span ${attrs} role="img" aria-label="${h(title)}" title="${h(title)}"${booking ? ` data-scheduling-entry="${h(booking.id)}"` : ''}></span>`;
    }
    const pressed = choice.value === selected;
    return `<button type="button" ${attrs} data-scheduling-choice="${h(choice.value)}" data-scheduling-at="${h(choice.at)}" data-scheduling-label="${h(choice.label)}" data-scheduling-resource="${h(choice.resourceLabel)}" aria-label="${h(choice.label)}" aria-pressed="${pressed}" tabindex="${pressed || (!selected && choice === choices[0]) ? 0 : -1}"></button>`;
  };
  const rows = Array.from({ length: last - first }, (_, index) => {
    const start = (first + index) * 60;
    return `<div class="study-hour"><time>${label(start)}</time>${columns.map(offset => cell(start + offset)).join('')}</div>`;
  });
  const legend = ['free', 'chosen', ...(busy.length ? ['booked'] : []), ...(blocked.length ? ['blocked'] : []), ...(gap ? ['gap'] : []), 'closed'];
  return `<section class="study-grid" data-scheduling-timetable="${h(prefix)}" data-squares="${count}" aria-label="${h(t('Choose a free time.'))}">
    <header class="study-grid-heading"><div class="study-grid-info"><strong>${h(t('{minutes} min', { minutes: study.minutes }))}${gap ? ` · ${h(t('Minimum gap {minutes} min', { minutes: gap }))}` : ''}</strong><span data-study-preview>${h(choices.find(item => item.value === selected)?.label || '')}</span></div>
    <div class="study-hour study-minutes"><span></span>${columns.map(value => `<span>${pad(value)}</span>`).join('')}</div></header>${rows.join('')}
    <div class="study-grid-key">${legend.map(kind => `<span><i class="study-square ${kind}"></i>${h(labels[kind])}</span>`).join('')}</div>
  </section>`;
}

export function paintStudyGrid(grid, preview = null) {
  if (!grid) return;
  const selected = grid.querySelector('[aria-pressed=true]');
  const start = preview || selected;
  const from = start ? Number(start.dataset.minute) : -Infinity;
  const tabStop = selected || grid.querySelector('button');
  grid.classList.toggle('previewing', Boolean(preview && preview !== selected));
  for (const square of grid.querySelectorAll('[data-minute]')) {
    const offset = Number(square.dataset.minute) - from;
    square.classList.toggle('in-range', offset >= 0 && offset < Number(grid.dataset.squares) * 5);
    square.classList.toggle('preview-start', square === preview && preview !== selected);
    if (square.matches('button')) square.tabIndex = square === tabStop ? 0 : -1;
  }
  grid.querySelector('[data-study-preview]').textContent = preview && preview !== selected ? t('Preview {time}', { time: preview.dataset.schedulingLabel }) : selected?.dataset.schedulingLabel || '';
}

export function installStudyGrid(root) {
  let drag;
  const squareOf = target => target?.closest('button.study-square');
  // Whitespace between rows and columns keeps the last preview, including its start marker.
  function previewAt(grid, target) {
    if (target?.matches('.study-grid, .study-hour')) return;
    const square = squareOf(target);
    paintStudyGrid(grid, grid.contains(square) ? square : null);
  }
  root.addEventListener('keydown', event => {
    const square = squareOf(event.target);
    if (!square) return;
    const grid = square.closest('.study-grid');
    const starts = [...grid.querySelectorAll('button')];
    const index = starts.indexOf(square);
    const minute = Number(square.dataset.minute);
    const actions = {
      ArrowRight: starts[index + 1], ArrowLeft: starts[index - 1],
      ArrowDown: starts.find(item => Number(item.dataset.minute) >= minute + 60),
      ArrowUp: starts.findLast(item => Number(item.dataset.minute) <= minute - 60),
      Home: starts[0], End: starts.at(-1),
    };
    if (!Object.hasOwn(actions, event.key)) return;
    event.preventDefault();
    actions[event.key]?.focus();
  });
  root.addEventListener('focusin', event => {
    const square = squareOf(event.target);
    if (square) paintStudyGrid(square.closest('.study-grid'), square);
  });
  root.addEventListener('focusout', event => {
    const grid = event.target.closest('.study-grid');
    if (grid && !grid.contains(event.relatedTarget)) paintStudyGrid(grid);
  });
  root.addEventListener('pointerover', event => {
    if (drag || event.pointerType === 'touch') return;
    const grid = event.target.closest('.study-grid');
    if (grid) previewAt(grid, event.target);
  });
  root.addEventListener('pointerout', event => {
    const grid = event.target.closest('.study-grid');
    if (grid && !drag && !grid.contains(event.relatedTarget)) paintStudyGrid(grid);
  });
  root.addEventListener('pointerdown', event => {
    const square = squareOf(event.target);
    if (!square || event.button !== 0 || !event.isPrimary) return;
    const grid = square.closest('.study-grid');
    drag = { grid, id: event.pointerId };
    grid.setPointerCapture(event.pointerId);
  });
  root.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId) previewAt(drag.grid, document.elementFromPoint(event.clientX, event.clientY));
  });
  root.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    const square = squareOf(document.elementFromPoint(event.clientX, event.clientY));
    const { grid } = drag;
    drag = null;
    if (square && grid.contains(square)) square.click();
    else paintStudyGrid(grid);
  });
  root.addEventListener('lostpointercapture', event => {
    if (drag?.id !== event.pointerId) return;
    paintStudyGrid(drag.grid);
    drag = null;
  });
}
