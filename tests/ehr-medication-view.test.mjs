import test from 'node:test';
import assert from 'node:assert/strict';
import { earlierDoseLabel, installMedicationChart, medicationTasks, recentAdministrations, reviewPanel } from '../ehr/medication-view.js';
import { setDemoNow } from '../ehr/model.js';

test('a credited round identifies the actual route and the administered dose', () => {
  const source = { route: 'IV', dose: '20 mg' };
  const actual = { prescribedDose: '10 mg' };
  assert.equal(earlierDoseLabel(source, actual), 'Covered by earlier dose (10 mg · IV)');
  assert.equal(earlierDoseLabel({ dose: '20 mg' }, {}), 'Covered by earlier dose (20 mg)');
});

test('pharmacy review shows only confirmed recent doses across encounters', () => {
  const priorDocument = globalThis.document;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  setDemoNow('2026-09-10T12:00:00Z');
  try {
    const record = {
      patient: { id: 'TEST' },
      encounters: [{ id: 'ed', type: 'Emergency', label: 'Erakorraline pöördumine' }],
      medications: [
        { id: 'once', name: 'Thiamine', dose: '100 mg', route: 'IV', status: 'Completed', encounterId: 'ed' },
        { id: 'ward', name: 'Insulin', dose: 'Correction scale', route: 'Subcutaneous', status: 'Active' },
        { id: 'nac', name: 'Acetylcysteine', dose: '250 mL', route: 'IV', encounterId: 'ed' },
        { id: 'error', name: 'Incorrect order', dose: '20 mg', route: 'IV', status: 'Entered in error' },
        { id: 'other', name: 'Older or unconfirmed', dose: '10 mg', route: 'Oral' },
      ],
      infusionEvents: [
        { medicationId: 'nac', action: 'started', time: '2026-09-10T09:30:00Z', runUntil: '2026-09-10T10:30:00Z' },
        { medicationId: 'other', action: 'started', time: '2026-09-10T10:30:00Z', status: 'Entered in error' },
      ],
      doseRecords: [
        { medicationId: 'once', action: 'given', time: '2026-09-10T09:18:00Z', plannedAt: '2026-09-10T09:00:00Z' },
        { medicationId: 'ward', action: 'given', time: '2026-09-10T11:00:00Z', units: 2 },
        { medicationId: 'error', action: 'given', time: '2026-09-10T10:00:00Z' },
        { medicationId: 'other', action: 'skipped', time: '2026-09-10T10:00:00Z' },
        { medicationId: 'other', action: 'given', time: '2026-09-07T10:00:00Z' },
        { medicationId: 'other', action: 'given', time: '2026-09-10T13:00:00Z' },
      ],
    };
    const surface = { addEventListener() {} };
    const state = { role: 'clinician', currentUser: { id: 'pharmacist', role: 'pharmacist' } };
    installMedicationChart({
      root: surface, dialog: surface,
      record: () => record,
      state,
      stamp: time => time.slice(11, 16),
      num: String,
    });
    const markup = recentAdministrations(record, { linkOrders: true });
    assert.match(markup, /11:00.*Insulin.*2 IU.*09:18.*data-recent-med="once".*Thiamine.*Emergency visit/);
    assert.match(markup, /10:30.*Acetylcysteine.*Infusion stopped.*09:30.*Acetylcysteine.*Infusion started/);
    assert.doesNotMatch(markup, /09:00|Older or unconfirmed|Correction scale|250 mL|Incorrect order/);
    assert.doesNotMatch(recentAdministrations(record), /data-recent-med=/);
    assert.equal(recentAdministrations({ ...record, doseRecords: [], infusionEvents: [] }), '');
    assert.match(reviewPanel(), /Pharmacist recommendations.*data-mc="pharmacist-review".*Add recommendation/);
    state.currentUser = { id: 'nurse', role: 'nurse' };
    assert.equal(reviewPanel(), '');
  } finally {
    globalThis.document = priorDocument;
  }
});

test('recommendation and response forms keep over-limit text and block saving until shortened', () => {
  const priorDocument = globalThis.document;
  const message = {
    value: 'A'.repeat(512),
    type: 'textarea',
    dataset: { mcTextLimit: '500' },
    nextElementSibling: {},
    setCustomValidity(error) { this.error = error; },
    setAttribute() {},
    closest: () => null,
    matches: selector => selector === '[data-mc-text-limit]',
    reportValidity() {},
  };
  globalThis.document = {
    head: { append() {} }, createElement: () => ({}),
    querySelector: selector => /#mc-(review-message|medicine-reason)$/.test(selector) ? message : null,
  };
  try {
    const listeners = new Map(), saved = [];
    const dialog = { addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(handler);
    } };
    installMedicationChart({ root: { addEventListener() {} }, dialog, saveChange: (path, body) => saved.push({ path, body }) });
    const update = () => listeners.get('input').forEach(handler => handler({ target: message }));
    const submit = listeners.get('submit').at(-1);
    const cases = [
      { id: 'mc-review-form', kind: '', limit: 500, field: 'message' },
      { id: 'mc-medicine-action', kind: 'intervene', limit: 500, field: 'message' },
      { id: 'mc-medicine-action', kind: 'response', limit: 200, field: 'reason' },
    ];
    for (const { id, kind, limit, field } of cases) {
      const event = { preventDefault() {}, target: { id, dataset: { kind, id: 'RX', patient: 'TEST' }, querySelector: () => message } };
      message.dataset.mcTextLimit = String(limit);
      message.value = 'A'.repeat(limit + 12);
      update();
      assert.equal(message.nextElementSibling.textContent, `${limit + 12} / ${limit} characters · Remove 12 characters before submitting.`);
      const before = saved.length;
      submit(event);
      assert.equal(saved.length, before);
      assert.equal(message.value.length, limit + 12);
      message.value = 'A'.repeat(limit);
      update();
      assert.equal(message.error, '');
      submit(event);
      assert.equal(saved.at(-1).body[field], message.value);
    }
  } finally {
    globalThis.document = priorDocument;
  }
});

test('medication worklist keeps the prescriber’s unsigned history and separates approval from countersignature', () => {
  const priorDocument = globalThis.document;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  try {
    const order = {
      name: 'Fictional medicine', author: 'Nurse', authorId: 'nurse', start: '2027-03-12T06:00:00Z', route: 'IV', dose: '5 mg', frequency: 'Once',
      encounterId: 'stay', startCondition: 'Only after review', nursingInstructions: 'Check <line>',
      verbalOrder: { orderedById: 'doc', receivedAt: '2027-03-12T05:50:00Z', readBack: true, mode: 'Telephone',
        recordedBy: 'Nurse A', recordedAt: '2027-03-12T06:01:00Z' }, approval: { status: 'Pending' },
    };
    const medications = ['Completed', 'Replaced', 'Stopped', 'Active'].map(status => ({ ...order, id: status, status }));
    const state = { role: 'clinician', currentUser: { role: 'doctor', id: 'doc' } };
    const surface = { addEventListener() {} };
    installMedicationChart({ root: surface, dialog: surface, state, stamp: String, num: String,
      records: () => [{ patient: { id: 'test', name: 'Test' }, medications,
        encounters: [{ id: 'prior', label: 'Previous admission' }, { id: 'stay', label: 'Current visit', start: '2027-03-11T08:00:00Z' }] }] });
    const mine = medicationTasks();
    assert.match(mine, /Current visit · 2027-03-11T08:00:00Z.*Telephone.*Nurse A.*2027-03-12T06:01:00Z/);
    assert.match(mine, /Only after review.*Check &lt;line&gt;/);
    assert.doesNotMatch(mine, /Previous admission|<line>/);
    assert.match(mine, /Order received 2027-03-12T05:50:00Z.*Order read-back confirmed/);
    for (const { id } of medications) assert.ok(mine.includes('data-mc-countersign="' + id + '"'));
    state.currentUser = { role: 'doctor', id: 'other', specialty: 'Infectious diseases' };
    const review = medicationTasks();
    assert.match(review, /data-mc-approve="Active"/);
    assert.match(review, /data-mc-reject="Active"/);
    assert.doesNotMatch(review, /data-mc-countersign|data-mc-approve="(Replaced|Stopped|Completed)"/);
    state.currentUser = { role: 'doctor', id: 'unrelated' };
    assert.equal(medicationTasks(), '');
    order.verbalOrder.countersignedAt = '2027-03-12T07:15:00Z';
    state.currentUser.id = 'doc';
    assert.equal(medicationTasks(), '');
  } finally { globalThis.document = priorDocument; }
});

