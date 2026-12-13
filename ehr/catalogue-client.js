// Use the staff API so searches share the session checks and expiry handling.
// Search terms stay in request bodies, out of URL histories and access logs.
let request;
export function installCatalogueApi(api) { request = api; }
export function queryCatalogue(params, signal) {
  return request('catalogues/search', params, 'POST', {}, 'json', signal);
}

const pending = new WeakMap();
export function cancelSearch(element) {
  const prior = pending.get(element);
  if (!prior) return;
  clearTimeout(prior.timer);
  prior.abort();
  pending.delete(element);
}

// Each field owns its request. Typing again or closing a picker invalidates it.
export function queueSearch(element, params, receive, failed, delay = 140) {
  cancelSearch(element);
  const controller = new AbortController();
  pending.set(element, controller);
  controller.timer = setTimeout(async () => {
    const current = () => element.isConnected && pending.get(element) === controller;
    if (!current()) return;
    try {
      const result = await queryCatalogue(params, controller.signal);
      if (current()) receive(result);
    } catch (error) {
      if (current()) failed?.(error);
    } finally {
      if (current()) pending.delete(element);
    }
  }, delay);
}

// Only the first page is debounced. A continuation is offered while the
// server still has matches, before any client-side filtering or deduplication.
export function queueSearchPages(element, params, receive, failed, delay) {
  let page = 0, received = 0;
  function load() {
    queueSearch(element, { ...params, page }, ({ rows, total }) => {
      received += rows.length;
      page++;
      receive(rows, rows.length && received < total ? load : null, total);
    }, failed, page ? 0 : delay);
  }
  load();
}
