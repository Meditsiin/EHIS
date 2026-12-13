import test from 'node:test';
import assert from 'node:assert/strict';
import { installMedicationChart, medicationPanels } from '../ehr/medication-view.js';
import { installInfectionOncology, microbiologyPanel } from '../ehr/infection-oncology-view.js';
import { seedCultures } from '../ehr/infection-oncology.js';
import { demoNow } from '../ehr/model.js';
import { h } from '../ehr/views.js';

test('visit-scoped medication blood panels and microbiology retain explicit All and patientwide reactions', () => {
  const previousDocument = globalThis.document;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  try {
    const blood = (id, encounterId) => ({ id, encounterId, product: id, units: 1, unitsIssued: [], urgency: 'Routine', status: 'Ordered', orderedAt: demoNow, neededAt: demoNow });
    const protocol = (id, encounterId) => ({ id, encounterId, status: 'Stopped', activatedAt: demoNow, ratio: { rbc: 3, plasma: 3, platelets: 1 }, packs: 1, timeline: [{ at: demoNow, by: 'Doctor', event: id }] });
    const record = {
      patient: { id: 'TEST', location: { setting: 'Inpatient' } },
      encounters: [{ id: 'current', label: 'Ward stay', status: 'Active' }, { id: 'oncology', label: 'Oncology visit', status: 'Scheduled' }],
      medications: [
        { id: 'WARD-RX', encounterId: 'current', drugId: 'paracetamol', name: 'WARD-MEDICINE', status: 'Active', route: 'Oral' },
        { id: 'ONCOLOGY-RX', encounterId: 'oncology', drugId: 'ondansetron', name: 'ONCOLOGY-MEDICINE', status: 'Scheduled', route: 'Oral' },
      ],
      bloodOrders: [blood('WARD-BLOOD', 'current'), blood('ONCOLOGY-BLOOD', 'oncology')],
      bloodProtocols: [protocol('WARD-PROTOCOL', 'current'), protocol('ONCOLOGY-PROTOCOL', 'oncology')],
      adverseReactions: [{ medicine: 'PATIENTWIDE-REACTION', severity: 'Moderate', onset: demoNow, encounterId: 'current' }],
    };
    const culture = (label, encounterId) => ({ ...structuredClone(seedCultures[0]), patientId: 'TEST', encounterId, label });
    const state = { role: 'clinician', encounterId: 'oncology', currentUser: { role: 'doctor' }, infectionOncology: { rows: [], cultures: [culture('WARD-CULTURE', 'current'), culture('ONCOLOGY-CULTURE', 'oncology')] } };
    const clicks = [], surface = { querySelector(selector) { assert.equal(selector, '#mc-erx-form'); return { addEventListener() {} }; }, addEventListener(type, callback) { if (type === 'click') clicks.push(callback); } };
    let dialog = '';
    const context = { state, root: surface, dialog: surface, record: () => record, records: () => [record], h, num: String, icon: () => '', stamp: value => value, patientIdentity: () => '', timeField: () => '', openDialog: (title, body) => { dialog = body; } };
    installMedicationChart(context);
    installInfectionOncology(context);
    const medication = medicationPanels();
    assert.match(medication, /ONCOLOGY-BLOOD/);
    assert.match(medication, /ONCOLOGY-PROTOCOL/);
    assert.doesNotMatch(medication, /WARD-BLOOD|WARD-PROTOCOL/);
    assert.match(medication, /PATIENTWIDE-REACTION/);
    assert.match(medication, /All encounters/);
    assert.match(microbiologyPanel('TEST'), /ONCOLOGY-CULTURE/);
    assert.doesNotMatch(microbiologyPanel('TEST'), /WARD-CULTURE/);
    const open = action => clicks.forEach(listener => listener({ target: {
      closest: selector => selector.includes('[data-mc]') ? { dataset: { mc: action } } : null,
    } }));
    open('eprescribe');
    assert.match(dialog, /value="ONCOLOGY-RX"/);
    assert.doesNotMatch(dialog, /value="WARD-RX"/);
    open('blood-order');
    assert.match(dialog, /value="oncology" selected/);
    open('mtp');
    assert.match(dialog, /value="oncology" selected/);
    state.encounterId = 'another-visit';
    assert.equal(medicationPanels(true), '', 'The day/week chart does not show blood from other visits');
    assert.equal(microbiologyPanel('TEST'), '');
    state.encounterId = 'all';
    assert.match(medicationPanels(), /WARD-BLOOD/);
    assert.match(microbiologyPanel('TEST'), /WARD-CULTURE/);
    open('eprescribe');
    assert.match(dialog, /value="WARD-RX"/);
    open('blood-order');
    assert.match(dialog, /value="" selected/);
    assert.doesNotMatch(dialog, /value="(?:current|oncology)" selected/);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
