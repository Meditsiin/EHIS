import { queryCatalogue, queueSearch, cancelSearch } from './catalogue-client.js';
import { products, sample } from './catalogue-data.js';
// The registry describes packages, not doses, formulary stock or therapeutic equivalence.
import { foldTerm } from './reference-search.js';
import { h, icon } from './views.js';
import { t } from './i18n.js';

let index;
export function searchProducts(query = '', atc = '') {
  index ??= products.map(([card, name, code, ingredient, strength, form, route, link, packages]) => ({
    card, name, code, ingredient, strength, form, route, link, packages,
    text: foldTerm([name, code, ingredient, strength, form, route, ...packages.flat()].join(' ')),
  }));
  const words = foldTerm(query).trim().split(/\s+/);
  return index.filter(item => (!atc || item.code === atc) && words.every(word => item.text.includes(word)));
}

export function spcUrl(link, code) {
  if (link === 'local' && /^\d+$/.test(code)) return 'https://www.ravimiregister.ee/Data/SPC/SPC_' + code + '.pdf';
  return /^https:\/\/(www\.ema\.europa\.eu|ec\.europa\.eu)\//.test(link) ? link : '';
}

const pageSize = 12;
const packageLine = (link, [code, size]) => {
  const url = spcUrl(link, code);
  const title = h(t('Summary of product characteristics')) + ' · ' + h(code);
  return `<div>${h(size)} · ${h(code)} ${url ? `<a href="${h(url)}" target="_blank" rel="noopener noreferrer" title="${title}" aria-label="${title}">${h(t('SPC'))}</a>` : ''}</div>`;
};
export function productResults(query, atc, page = 0) {
  const matches = searchProducts(query, atc), offset = pageSize * page;
  return renderProducts({ rows: matches.slice(offset, offset + pageSize), total: matches.length }, page);
}
export function renderProducts({ rows, total }, page) {
  const offset = pageSize * page;
  if (!total) return `<p class="small muted">${h(t('No matching options.'))}</p>`;
  const step = (label, next, disabled) => `<button type="button" class="text-button" data-product-page="${next}" ${disabled ? 'disabled' : ''}>${h(t(label))}</button>`;
  return `<div class="row wrap small">${offset + 1}–${Math.min(total, offset + pageSize)} / ${total}
    ${total > pageSize ? step('Previous', page - 1, page === 0) + step('Next', page + 1, offset + pageSize >= total) : ''}</div>
    <div class="table-scroll"><table class="mc-table"><thead><tr><th>${h(t('Medicine'))}</th><th>${h(t('Active ingredients'))}</th><th>${h(t('Routes and forms'))}</th><th>${h(t('Packages and product information'))}</th></tr></thead>
    <tbody>${rows.map(item => `<tr><td><strong>${h(item.name)}</strong><br>${h(item.strength)}</td><td>${h(item.ingredient)}<br>${h(item.code)}</td><td>${h(item.form)}<br>${h(item.route)}</td><td>${item.packages.map(pack => packageLine(item.link, pack)).join('')}</td></tr>`).join('')}</tbody></table></div>`;
}

// ATC codes with registered products. A medicine of another code offers no browser, since it would open empty.
// The first browser drawn asks the server once; those already on screen are then removed.
let registered;
function listed(atc) {
  if (registered === undefined) {
    registered = null;
    Promise.resolve().then(() => queryCatalogue({ kind: 'product-codes' })).then(({ codes }) => {
      registered = new Set(codes);
      for (const box of document.querySelectorAll('[data-product-atc]')) if (!listed(box.dataset.productAtc)) {
        const row = box.closest('.mc-products-row');
        row?.previousElementSibling.querySelector('[data-product-toggle]').remove();
        (row || box).remove();
      }
    }, () => { registered = undefined; });
  }
  return !atc || !registered || registered.has(atc);
}

// An ATC match offers a choice of products. Never guess a specific package from a generic order.
// SIM13 4F11: `linked` uses the page's own search box (the formulary search), so one query searches both lists.
export function productBrowser(atc = '', query = '', expanded = Boolean(query), linked = false) {
  if (!listed(atc)) return '';
  return `<details class="mc-products" data-product-atc="${h(atc)}" ${expanded ? 'open' : ''}>
    <summary class="text-button">${[...new Set([t('Medicine register'), atc || 'Ravimiregister', t('SPC')])].map(h).join(' · ')}</summary>
    <p class="small muted" data-product-note>${sample ? 'Demo' : h(t('Estonian human medicines, 12 Dec 2026. Check the product, strength and package before opening the SPC.'))}</p>
    <input type="${linked ? 'hidden' : 'search'}" data-product-query autocomplete="off" aria-label="${h(t('Search the medicine register'))}" placeholder="${h(t('Name, active ingredient, ATC or package code'))}" value="${h(query)}"/>
    <div data-product-results></div></details>`;
}
// In a table the browser opens as a full-width row beneath the medicine, so the list keeps its column widths.
// The row keeps the <details>: background refreshes restore open ones (readingPosition in app.js).
export const productToggle = atc => !listed(atc) ? '' : `<button type="button" class="text-button" data-product-toggle aria-expanded="false">${h(t('Medicine register'))}${icon('chevronDown')}</button>`;
export const productRow = (atc, columns, className = '') => !listed(atc) ? '' : `<tr class="${className} mc-products-row"><td colspan="${columns}">${productBrowser(atc)}</td></tr>`;

export function installProductSearch(surface) {
  function show(box, page = 0) {
    const target = box.querySelector('[data-product-results]');
    target.textContent = t('Loading…');
    queueSearch(target, { kind: 'products', query: box.querySelector('[data-product-query]').value, filter: box.dataset.productAtc, page }, result => {
      if (result.sample) box.querySelector('[data-product-note]').textContent = 'Demo';
      target.innerHTML = renderProducts(result, page);
    }, () => { target.textContent = t('Could not load the reference data.'); });

  }
  surface.addEventListener('toggle', ({ target }) => {
    if (!target.matches('[data-product-atc]')) return;
    target.closest('.mc-products-row')?.previousElementSibling.querySelector('[data-product-toggle]').setAttribute('aria-expanded', target.open);
    if (target.open && !target.querySelector('[data-product-results]').children.length) show(target);
  }, true);
  surface.addEventListener('input', ({ target }) => {
    if (target.matches('[data-product-query]')) show(target.closest('[data-product-atc]'));
    if (target.matches('#mc-other-name, #mc-own-name') && target.dataset.suggestions) {
      const suggestions = document.getElementById(target.dataset.suggestions);
      cancelSearch(target);
      suggestions.replaceChildren();
      if (target.value.trim().length >= 2) queueSearch(target, { kind: 'product-names', query: target.value }, ({ rows }) => {
        suggestions.replaceChildren(...[...new Set(rows)].filter(name => name.length <= target.maxLength).map(name => new Option(name, name)));
      });
    }
  });
  surface.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('[data-product-query]')) event.preventDefault();
  });
  surface.addEventListener('click', event => {
    const toggle = event.target.closest('[data-product-toggle]')?.closest('tr').nextElementSibling.querySelector('details');
    if (toggle) toggle.open = !toggle.open;
    const button = event.target.closest('[data-product-page]');
    const box = button?.closest('[data-product-atc]');
    if (box) show(box, Number(button.dataset.productPage));
  });
}
