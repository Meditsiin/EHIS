import test from 'node:test';
import assert from 'node:assert/strict';
import { installOrders } from '../ehr/orders-view.js';

test('order requester search preserves external names and applies only explicit choices or clearing', () => {
  const previousDocument = globalThis.document, previousAddEventListener = globalThis.addEventListener;
  globalThis.document = { head: { append() {} }, createElement: () => ({}), addEventListener() {} };
  globalThis.addEventListener = () => {};
  try {
    const listeners = new Map(), search = { value: '' };
    const surface = { addEventListener(type, handler) { listeners.set(type, handler); }, querySelector: () => search };
    const state = {
      patientId: 'patient', currentUser: { id: 'doctor', name: 'Local Doctor', role: 'doctor' },
      demoUsers: [{ id: 'doctor', name: 'Local Doctor', role: 'doctor' }],
      orders: [], staffUpdates: [], imagingOrders: [], referrals: [], consilia: [], bedBookings: [],
      serviceOrders: ['Local Doctor', 'External Clinician'].map((requester, index) => ({ id: 'service-' + index, patientId: 'patient', label: requester + ' order', requester, status: 'Requested' })),
    };
    let html = '', renders = 0;
    installOrders({ state, root: { addEventListener() {} }, dialog: surface, records: () => [], patientIdentity: () => '', openDialog(title, body) { html = body; renders++; } });
    listeners.get('click')({ target: { closest: () => ({ dataset: { orders: 'list' } }) } });
    assert.match(html, /data-staff-choice="External Clinician"/);
    assert.match(html, /data-staff-choice="Local Doctor"/);

    const change = selected => listeners.get('change')({ target: { id: 'orders-requester', value: selected } });
    search.value = 'External';
    change('');
    assert.equal(renders, 1, 'Typing keeps the search results available without replacing the dialog');
    assert.equal(state.orderFilter.requester, '');

    change('External Clinician');
    assert.equal(state.orderFilter.requester, 'External Clinician');
    assert.match(html, /data-order-detail="service\|service-1"/);
    assert.doesNotMatch(html, /data-order-detail="service\|service-0"/);
    search.value = '';
    change('');
    assert.equal(state.orderFilter.requester, '');
    assert.match(html, /data-order-detail="service\|service-0"/);
    assert.match(html, /data-order-detail="service\|service-1"/);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousAddEventListener === undefined) delete globalThis.addEventListener;
    else globalThis.addEventListener = previousAddEventListener;
  }
});
