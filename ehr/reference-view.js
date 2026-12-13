import { rhk, ncsp, rfk, atc, elhr, other } from './catalogue-data.js';
import { queueSearch, cancelSearch, queryCatalogue } from './catalogue-client.js';
import { renderProducts } from './product-register.js';
import { searchRows } from './reference-search.js';
import { h, field, searchableSelect } from './views.js';
import { t } from './i18n.js';

export const references = [rhk, ncsp, rfk, atc, elhr, ...other];
const pageSize = 25;

export async function showReferences(app) {
  const marker = app.dialog.querySelector('#reference-loading');
  const { systems: headers, sample } = await queryCatalogue({ kind: 'systems' });
  if (!marker?.isConnected) return;
  const snomed = { key: 'snomed', title: t('SNOMED CT subset (demo)'), source: 'https://teabekeskus.tehik.ee/et/terminoloogiastandardid/snomed-ct',
    rows: app.state.admin.config.snomed.map(item => [item.conceptId, item.et, item.label, item.hierarchy]) };
  const medicines = { key: 'ravimiregister', title: 'Ravimiregister · SPC', source: 'https://www.ravimiregister.ee/?pv=PublicDownloads' };
  const systems = [...headers, ...(snomed.rows.length ? [snomed] : []), medicines];
  const options = systems.map(system => [system.key, h(system.group ? t(system.group) + ' · ' + system.title : system.title)]);
  app.openDialog('Reference data', `<div class="stack" id="reference-browser">
    ${sample ? '<strong>' + h(t('Sample data')) + ' · Demo</strong>' : ''}
    ${field('Code system', searchableSelect('reference-system', 'Code system', options, 'rhk10'))}
    ${field('Search by code or term', `<input type="search" id="reference-query" placeholder="${h(t('Code'))} / ${h(t('Term'))}" maxlength="160" autocomplete="off"/>`)}
    <div id="reference-page"></div>
    <small class="muted">${h(t('Reference lists include categories. Available orders, prices and medicines depend on local settings.'))}</small>
    <small><a target="_blank" rel="noopener noreferrer" href="/THIRD_PARTY_DATA.md">${h(t('Data sources and terms'))}</a></small>
    </div>`, undefined, undefined, 'reference');
  const root = app.dialog.querySelector('#reference-browser');
  const picker = root.querySelector('#reference-system'), query = root.querySelector('#reference-query');
  const page = root.querySelector('#reference-page');
  let index = 0;
  function render(system, shown, total) {
    const start = index * pageSize;
    const summary = total ? t('{first}–{last} of {count}', { first: start + 1, last: start + shown.length, count: total }) : t('No matching options.');
    page.innerHTML = `<div class="spread wrap">
      <a href="${h(system.source)}" target="_blank" rel="noopener noreferrer">${h(t('Source'))} · ${h(system.title)} ${h(system.version || '')}</a>
      <div class="row"><button type="button" class="text-button" data-step="-1" ${start ? '' : 'disabled'}>${h(t('Previous'))}</button>
      <span class="small" role="status">${h(summary)}</span>
      <button type="button" class="text-button" data-step="1" ${start + pageSize >= total ? 'disabled' : ''}>${h(t('Next'))}</button></div>
    </div><div class="table-scroll"><table><thead><tr><th>${h(t('Code'))}</th><th>${h(t('Term'))}</th></tr></thead>
    <tbody>${shown.map(([code, et, en, extra, uri]) => `<tr><td><strong>${h(code)}</strong></td><td><span lang="et">${h(et)}</span>${en && en !== et ? '<br><span lang="en">' + h(en) + '</span>' : ''}${extra ? '<br><small class="muted">' + h(extra) + '</small>' : ''}${uri ? '<br><small class="muted">' + h(uri) + '</small>' : ''}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function search(next = 0, delay = 0, focus = '') {
    cancelSearch(page);
    const system = systems.find(item => item.key === picker.value);
    if (!system) return;
    index = next;
    page.textContent = t('Loading…');
    if (system === snomed) {
      const rows = query.value.trim() ? searchRows(system.rows, query.value, system.rows.length) : system.rows;
      render(system, rows.slice(index * pageSize, (index + 1) * pageSize), rows.length);
      return;
    }
    const kind = system === medicines ? 'products' : 'reference';
    queueSearch(page, { kind, system: system.key, query: query.value, page: index }, result => {
      if (system === medicines) {
        page.innerHTML = `<a href="${h(system.source)}" target="_blank" rel="noopener noreferrer">${h(t('Source'))} · Ravimiregister · ${sample ? 'Demo' : '2026-12-12'}</a><div class="mc-products">${renderProducts(result, index)}</div>`;
      } else render(system, result.rows, result.total);
      if (focus) page.querySelector(focus)?.focus();
    }, () => { page.textContent = t('Could not load the reference data.'); }, delay);
  }
  picker.addEventListener('change', () => { query.value = ''; search(); query.focus(); });
  query.addEventListener('input', () => search(0, 140));
  page.addEventListener('click', event => {
    const step = event.target.closest('[data-product-page]'), button = event.target.closest('[data-step]');
    if (step) search(Number(step.dataset.productPage));
    else if (button) search(index + Number(button.dataset.step), 0, '[data-step="' + button.dataset.step + '"]:enabled');
  });
  search();
  query.focus();
}
