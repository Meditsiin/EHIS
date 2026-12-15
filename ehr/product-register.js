import { queueSearch, cancelSearch } from './catalogue-client.js';
import { products, sample } from './catalogue-data.js';
// The registry describes packages, not doses, formulary stock or therapeutic equivalence.
import { foldTerm } from './reference-search.js';
import { h } from './views.js';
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

// An ATC match offers a choice of products. Never guess a specific package from a generic order.
// SIM13 4F11: `linked` uses the page's own search box (the formulary search), so one query searches both lists.
export function productBrowser(atc = '', query = '', expanded = Boolean(query), linked = false) {
  return `<details class="mc-products" data-product-atc="${h(atc)}" ${expanded ? 'open' : ''}>
    <summary class="text-button">${h(t('Medicine register'))} · ${atc ? h(atc) : 'Ravimiregister'} · ${h(t('SPC'))}</summary>
    <p class="small muted" data-product-note>${sample ? 'Demo' : h(t('Estonian human medicines, 12 Dec 2026. Check the product, strength and package before opening the SPC.'))}</p>
    <input type="${linked ? 'hidden' : 'search'}" data-product-query autocomplete="off" aria-label="${h(t('Search the medicine register'))}" placeholder="${h(t('Name, active ingredient, ATC or package code'))}" value="${h(query)}"/>
    <div data-product-results></div></details>`;
}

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
    if (target.matches('[data-product-atc]') && target.open && !target.querySelector('[data-product-results]').children.length) show(target);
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
    const button = event.target.closest('[data-product-page]');
    const box = button?.closest('[data-product-atc]');
    if (box) show(box, Number(button.dataset.productPage));
  });
}
