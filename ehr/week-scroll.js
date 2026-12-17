import { addDays } from './model.js';
import { installTableScroll } from './table-scroll.js';

// Keep a week of room on either side. Fill it only when it enters the viewport.
// Retaining existing cells preserves open cards, keyboard focus and drag targets.
export function installWeekScroll(scroll, { date, offset, renderWeek, onDate, onResize }) {
  const table = scroll.querySelector('table'), head = table.tHead.rows[0], body = table.tBodies[0];
  const hour = row => Number(row.cells[0].textContent.slice(0, 2));
  const bounds = section => [hour(section.rows[0]), hour(section.rows[section.rows.length - 1])];
  const weeks = [null, { start: head.cells[1].dataset.schedulingColumn, hours: bounds(body) }, null];
  const blank = row => {
    const cell = document.createElement(row === head ? 'th' : 'td');
    cell.colSpan = 7;
    cell.setAttribute('aria-hidden', 'true');
    return cell;
  };
  for (const row of table.rows) {
    row.cells[0].after(blank(row));
    row.append(blank(row));
  }
  const width = () => (table.getBoundingClientRect().width - head.cells[0].getBoundingClientRect().width) / 3;
  const visible = () => scroll.clientWidth - head.cells[0].getBoundingClientRect().width;

  function fill(side) {
    if (weeks[side]) return;
    const start = addDays(weeks[1].start, side === 0 ? -7 : 7);
    const fragment = document.createElement('template');
    fragment.innerHTML = renderWeek(start);
    const next = fragment.content.querySelector('table'), source = next.tBodies[0];
    const [from, to] = bounds(source), [first, last] = bounds(body);
    const edge = row => side === 0 ? row.cells[1] : row.lastElementChild;
    const columns = row => [...row.cells].slice(1);
    edge(head).replaceWith(...columns(next.tHead.rows[0]));
    const earliest = Math.min(first, from);
    for (let h = earliest; h <= Math.max(last, to); h++) {
      let row = body.rows[h - earliest];
      if (h < first || h > last) {
        row = body.insertRow(h - earliest);
        const label = body.querySelector('.scheduling-hour').cloneNode(true);
        label.querySelector('time').textContent = String(h).padStart(2, '0') + ':00';
        row.append(label);
        for (const week of weeks) {
          if (!week) row.append(blank(row));
          else for (let day = 0; day < 7; day++) row.insertCell();
        }
      }
      const incoming = source.rows[h - from];
      edge(row).replaceWith(...(incoming ? columns(incoming) : Array.from({ length: 7 }, () => document.createElement('td'))));
    }
    weeks[side] = { start, hours: [from, to] };
  }

  function shift(direction) {
    const removed = direction > 0 ? weeks.shift() : weeks.pop();
    if (direction > 0) weeks.push(null);
    else weeks.unshift(null);
    for (const row of table.rows) {
      for (let i = 0; i < (removed ? 7 : 1); i++) row.deleteCell(direction > 0 ? 1 : -1);
      if (direction > 0) row.append(blank(row));
      else row.cells[0].after(blank(row));
    }
    const hours = weeks.filter(Boolean).flatMap(week => week.hours);
    for (const row of [...body.rows]) if (hour(row) < Math.min(...hours) || hour(row) > Math.max(...hours)) row.remove();
  }

  function update() {
    if (!scroll.isConnected) return;
    const span = width(), shown = visible(), left = scroll.scrollLeft;
    if (!span || shown <= 0) return;
    if (left < span - 0.5) fill(0);
    if (left + shown > span * 2 + 0.5) fill(2);
    const center = left + shown / 2;
    const direction = center < span ? -1 : center >= 2 * span ? 1 : 0;
    // On a phone the day strip should follow a swipe even within the same week.
    if ((direction || shown <= span / 7 + 1) && !bar.dragging) {
      const index = Math.floor(center * 7 / span) - 7;
      const current = addDays(weeks[1].start, index);
      if (direction) {
        // A fractional column edge can cross the centre before the half-pixel
        // visibility threshold. Never promote an unfilled spacer to the middle.
        fill(1 + direction);
        shift(direction);
        scroll.scrollLeft = left - direction * span;
        bar.sync();
      }
      if (current !== date) {
        const selected = head.querySelector(`[data-scheduling-column="${current}"]`).cellIndex;
        for (const row of table.rows) {
          row.querySelector('.scheduling-selected-column')?.classList.remove('scheduling-selected-column');
          row.cells[selected].classList.add('scheduling-selected-column');
        }
        date = current;
        onDate(date, Boolean(direction));
      }
    }
    scroll.dataset.weekOffset = (scroll.scrollLeft - span) / span;
  }

  const span = width(), shown = visible();
  const day = head.querySelector(`[data-scheduling-column="${date}"]`).cellIndex - 2;
  const initial = (day + 1) * span / 7 <= shown + 0.5 ? 0 : Math.min(span - shown, (day + 0.5) * span / 7 - shown / 2);
  scroll.scrollLeft = span + (offset == null ? initial : offset * span);
  const bar = installTableScroll(scroll, { onRelease: update, onResize() {
    const position = Number(scroll.dataset.weekOffset);
    if (Number.isFinite(position)) scroll.scrollLeft = (1 + position) * width();
    update();
    onResize();
  } });
  scroll.addEventListener('scroll', update, { passive: true });
  update();
}
