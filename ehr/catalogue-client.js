// Use the staff API so searches share the session checks and expiry handling.
// Search terms stay in request bodies, out of URL histories and access logs.
let request;
export function installCatalogueApi(api) { request = api; }
export function queryCatalogue(params, signal) {
  // Registrars can look up addresses without access to clinical catalogues.
  if (params.kind === 'address') return request('addresses/search', { query: params.query, page: params.page }, 'POST', {}, 'json', signal);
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
  // A nested form can cover the catalogue during the debounce or the request.
  // Resume only the still-current field when its own card is mounted again.
  function whenActive(run) {
    if (pending.get(element) !== controller) return;
    if (element.isConnected) return run();
    element.closest?.('.dialog-body')?.addEventListener('dialogrestore', () => whenActive(run), { once: true });
  }
  controller.timer = setTimeout(() => whenActive(async () => {
    try {
      const result = await queryCatalogue(params, controller.signal);
      whenActive(() => { pending.delete(element); receive(result); });
    } catch (error) {
      whenActive(() => { pending.delete(element); failed?.(error); });
    }
  }), delay);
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
