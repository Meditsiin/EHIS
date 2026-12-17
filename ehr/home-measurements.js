// Patient-reported readings stay separate from the ward's observations and scoring.
import { selfMeasurements, measurementFieldLabels, measurementText } from './interop.js';
import { h, decimalText, badge } from './views.js';
import { t } from './i18n.js';

const label = key => t(measurementFieldLabels[key]);
const valueText = (type, row) => measurementText(type, row.values, label, decimalText);
const flag = row => row.flagged ? badge('Outside the target range', 'amber') : '';

// Keep paired pressures on the same axis. PD volumes and bag strength have different units.
function plot(rows, fields, unit, stamp) {
  const first = Date.parse(rows[0].at), last = Date.parse(rows.at(-1).at);
  const values = rows.flatMap(row => fields.map(([key]) => row.values[key]));
  const low = Math.min(...values), high = Math.max(...values);
  const series = fields.map(([key], index) => {
    const points = rows.map((row, i) => {
      const value = row.values[key];
      const x = last === first ? 160 : 6 + 308 * (Date.parse(row.at) - first) / (last - first);
      const y = high === low ? 44 : 80 - 72 * (value - low) / (high - low);
      const gap = !i || (row.source === 'demoCGM' && Date.parse(row.at) - Date.parse(rows[i - 1].at) > 5 * 60000);
      return { x: x.toFixed(2), y: y.toFixed(2), gap, text: `${stamp(row.at)} · ${label(key)} ${decimalText(value)} ${unit}` };
    });
    const colour = index ? 'var(--chart-purple)' : 'var(--chart-teal)';
    const path = points.map(p => (p.gap ? 'M' : 'L') + p.x + ',' + p.y).join(' ');
    return `<g stroke="${colour}" fill="${colour}"><path fill="none" stroke-width="2" vector-effect="non-scaling-stroke" d="${path}"/>${points.map(p => `<circle cx="${p.x}" cy="${p.y}" r="3"><title>${h(p.text)}</title></circle>`).join('')}</g>`;
  }).join('');
  const names = fields.map(([key]) => label(key)).join(' / ');
  return `<div class="home-plot"><div class="home-legend">${fields.map(([key]) => `<span>${h(label(key))}</span>`).join('')} (${h(unit)})</div>
    <div class="home-axis">${high === low ? h(decimalText(low)) : `<span>${h(decimalText(high))}</span><span>${h(decimalText(low))}</span>`}</div>
    <svg viewBox="0 0 320 88" preserveAspectRatio="none" role="img" aria-label="${h(names)} (${h(unit)})"><path d="M0 8H320 M0 44H320 M0 80H320" fill="none" stroke="var(--line)"/>${series}</svg>
    <div class="home-times"><time>${h(stamp(rows[0].at))}</time><time>${h(stamp(rows.at(-1).at))}</time></div></div>`;
}

export function homeMeasurements(readings, stamp) {
  const groups = Map.groupBy(readings.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at)),
    row => row.source === 'demoCGM' ? 'demoCGM' : row.type);
  return `<div class="home-trends">${Array.from(groups, ([id, rows]) => {
    const type = selfMeasurements.find(item => item.id === rows[0].type);
    if (!type) return '';
    const title = id === 'demoCGM' ? t('Sensor glucose (demo CGM)') : t(type.label);
    const latest = rows[0];
    const units = Map.groupBy(type.fields, field => field[3] || type.unit);
    return `<section class="home-series" data-home-series="${h(id)}">
      <div class="row wrap"><strong>${h(title)}</strong><span class="small muted">${h(stamp(latest.at))}</span></div>
      <div class="row wrap"><strong>${h(valueText(type, latest))}</strong>${flag(latest)}</div>
      ${rows.length > 1 ? `${Array.from(units, ([unit, fields]) => plot(rows.toReversed(), fields, unit, stamp)).join('')}
      <details><summary>${h(t('All readings ({count})', { count: rows.length }))}</summary>
      ${rows.map(row => `<div class="row wrap small"><time>${h(stamp(row.at))}</time><strong>${h(valueText(type, row))}</strong>${flag(row)}</div>`).join('')}</details>` : ''}
    </section>`;
  }).join('')}</div>`;
}
