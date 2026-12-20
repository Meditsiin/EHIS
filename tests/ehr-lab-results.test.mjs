import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { sample } from '../ehr/catalogue-data.js';
import { typedDecimals, previousText, callRequired, externalResultButton, qualitativeObservations, criticalFlag, draftResult, resultDetail, isAcknowledged, draftPocResult, mayAcknowledge, escalationDue, handleLabClick, changesSinceYesterday, resultOwner, mayAcknowledgeOnBehalf, criticalImagingRecipients, notifiable, actualTime, egfrFrom, typedNumber, resultFlag, isCritical, phonedContent, entryReference } from '../ehr/lab-results.js';
import { workflowEvent, specimenText } from '../ehr/staff.js';
import { draftOrder, getCareEvents, demoNow, addDays, tallinnTimeToISO } from '../ehr/model.js';
import { bilirubinThresholds } from '../ehr/perinatal.js';
import { referenceFor } from '../ehr/infection-oncology.js';
import { clinicalWorkItems } from '../ehr/clinical-worklist.js';
import { h, surgicalSpecimenText, resultNumber } from '../ehr/views.js';
import { inLanguage } from '../ehr/i18n.js';
import { latestLabs } from '../ehr/or-icu.js';
import { todaysResultsText } from '../ehr/documents.js';

const maya = 'DEMO-2048';
const minutesAgo = minutes => new Date(Date.parse(demoNow) - minutes * 60000).toISOString();

test('external result entry requires both laboratory workspace and the right', () => {
  const currentUser = { role: 'laboratory' };
  assert.match(externalResultButton({ role: 'laboratory', currentUser }), /data-lab-external/);
  assert.equal(externalResultButton({ role: 'clinician', currentUser }), '');
  assert.equal(externalResultButton({ role: 'laboratory', currentUser: { ...currentUser, permissions: [] } }), '');
});

test('changes since yesterday use the last samples on consecutive Tallinn days up to the clinical clock', () => {
  const sample = (time, value) => ({ testId: 'hb', time, value });
  const previous = sample('2026-12-11T21:59:00Z', 125), current = sample('2026-12-11T22:01:00Z', 132);
  const samples = [current, previous, sample('2026-12-11T10:00:00Z', 110), sample('2026-12-12T10:00:00Z', 145)];
  const { yesterday, pairs } = changesSinceYesterday(samples, '2026-12-12T00:30:00+02:00');
  assert.equal(yesterday, '2026-12-11');
  assert.deepEqual(pairs.map(pair => [pair.previous, pair.current]), [[previous, current]]);
  assert.deepEqual(changesSinceYesterday(samples, '2026-12-13T10:00:00+02:00').pairs, []);
});

test('surgical specimen display includes the labelled source and escapes entered text', () => {
  const text = surgicalSpecimenText({ container: 'P1', site: 'Peritoneum <test>', side: 'Not applicable', material: 'Biopsy' });
  assert.match(text, /P1/);
  assert.match(text, /Peritoneum &lt;test&gt;/);
  assert.match(text, /Biopsy/);
  assert.equal(surgicalSpecimenText(null), '');
  const row = { id: 'P', status: 'Released', version: 1, amendments: [], report: { conclusion: 'Reported' }, surgicalSpecimen: { container: 'P1', site: 'Peritoneum <test>', side: 'Not applicable', material: 'Biopsy' }, releasedBy: 'Lab', releasedAt: '2026-12-04T08:00:00Z' };
  const detail = resultDetail(row, { h, stamp: value => value, acknowledgements: [] }, { acknowledge: false });
  assert.match(detail, /P1/);
  assert.match(detail, /Peritoneum &lt;test&gt;/);
  assert.match(detail, /Biopsy/);
});

test('phone notification uses the shared day-first time reader without reinterpreting its ISO instant', () => {
  let saved;
  const at = '2026-12-07T06:30:00.000Z';
  const handled = handleLabClick({ dataset: { labCallSave: 'LAB-123' } }, {
    dialog: { querySelector: id => id === '#lab-call-recipient' ? { value: 'Siim Pärn' } : { checked: true } },
    readInputTime: selector => { assert.equal(selector, '#lab-call-at'); return at; },
    saveChange: (route, body) => { saved = { route, body }; },
  });
  assert.equal(handled, true);
  assert.equal(saved.route, 'lab-results/LAB-123/phone');
  assert.deepEqual(saved.body, { recipient: 'Siim Pärn', at, readBack: true });
});

test('result entry shows the last released value of the same analyte', () => {
  const rows = [
    { id: 'LAB-1', patientId: maya, status: 'Released', time: '2026-12-03T08:00:00Z', values: { paracetamol: 74 } },
    { id: 'LAB-2', patientId: maya, status: 'Released', time: '2026-12-04T08:00:00Z', values: { paracetamol: 18 } },
    { id: 'LAB-3', patientId: maya, status: 'In progress', time: '2026-12-05T08:00:00Z', values: { paracetamol: 5 } },
    { id: 'LAB-4', patientId: 'DEMO-OTHER', status: 'Released', time: '2026-12-06T08:00:00Z', values: { paracetamol: 99 } },
  ];
  const ctx = { labResults: rows, h, num: String, stamp: value => value.slice(0, 10) };
  assert.equal(previousText(ctx, { id: 'LAB-3', patientId: maya }, 'paracetamol'), ' · Previous 18, 2026-12-04');
  assert.equal(previousText(ctx, { id: 'LAB-3', patientId: maya }, 'ethanol'), '');
});

test('result acknowledgement sends the version captured by its review dialog', () => {
  let saved, buttons;
  const row = { id: 'LAB-123', patientId: maya, orderId: 'ORD-1', version: 4, status: 'Released', label: 'CRP', values: { crp: 4 }, amendments: [], releasedAt: '2026-12-04T08:00:00Z', releasedBy: 'Laboratory' };
  handleLabClick({ dataset: { acknowledge: 'lab|LAB-123' } }, {
    labResults: [row], records: [{ patient: { id: maya } }], acknowledgements: [], h, num: String, stamp: value => value,
    currentUser: { id: 'demo-andres', role: 'doctor' }, teams: [], assignments: [], orders: [{ id: 'ORD-1', requesterId: 'demo-andres' }],
    patientIdentity: () => '', openDialog: (title, body, footer) => { buttons = footer; },
  });
  const capturedVersion = buttons.match(/data-acknowledge-version="(\d+)"/)[1];
  row.version = 5;
  const handled = handleLabClick({ dataset: { acknowledgeConfirm: 'lab|LAB-123', acknowledgeVersion: capturedVersion } }, {
    dialog: { querySelector: () => ({ value: 'Reviewed the displayed result.' }) },
    saveChange: (route, body) => { saved = { route, body }; },
  });
  assert.equal(handled, true);
  assert.deepEqual(saved, { route: 'acknowledgements', body: { sourceType: 'lab', sourceId: 'LAB-123', expectedVersion: 4, comment: 'Reviewed the displayed result.' } });
});

const observation = (data, id) => data.records.find(record => record.patient.id === maya).observations.find(item => item.id === id);

test('critical limits and result validation are shared demo rules', () => {
  assert.deepEqual([criticalFlag('paracetamol', 74), criticalFlag('paracetamol', 151), criticalFlag('ethanol', 1.9), criticalFlag('ethanol', 3.6), criticalFlag('salicylate', 701)], ['', 'high', '', 'high', 'high'], 'Toxicology levels phone above the demo limits');
  assert.deepEqual([criticalFlag('potassium', 6.8), criticalFlag('potassium', 2.5), criticalFlag('potassium', 4), criticalFlag('hb', 65), criticalFlag('hb', 210), criticalFlag('alt', 900)], ['high', 'low', '', 'low', '', '']);
  const renal = ['sodium', 'potassium'];
  assert.deepEqual(draftResult(renal, { values: { sodium: 138 } }), { values: { sodium: 138 } }, 'A draft may be partial');
  assert.deepEqual(draftResult(renal, { values: { sodium: 138 } }, true), { values: { sodium: 138 } }, 'blank analytes are not reported');
  assert.throws(() => draftResult(renal, { values: { sodium: Number.NaN } }), /valid number for Sodium/);
  assert.throws(() => draftResult(renal, { values: { sodium: -1 } }), /valid number/);
  assert.throws(() => draftResult(renal, { values: { crp: 4 } }), /ordered tests/);
  assert.throws(() => draftResult(['histology'], { report: { conclusion: 'x' } }, true), /every report section/);
  assert.throws(() => draftOrder({ testIds: ['histology', 'crp'], timing: 'now', priority: 'routine' }, maya), /separate order/);
  assert.equal(draftOrder({ testIds: ['histology'], timing: 'now', priority: 'routine' }, maya).specimen, 'Tissue · formalin');
});

test('a bedside glucose needs the patient’s own wristband and a valid value', () => {
  const orders = [{ id: 'ORD-0001', patientId: maya, testIds: ['pocglucose'] }], item = { patientId: maya, orderId: 'ORD-0001' };
  assert.throws(() => draftOrder({ testIds: ['pocglucose', 'crp'], timing: 'now', priority: 'routine' }, maya), /bedside test as a separate order/);
  assert.throws(() => draftPocResult(item, { orders }, { wristband: 'DEMO-2051', value: 5 }), /wristband/);
  assert.throws(() => draftPocResult(item, { orders }, { wristband: maya, value: 'x' }), /valid number/);
  assert.deepEqual(draftPocResult(item, { orders }, { wristband: ' demo-2048 ', value: 2.1 }), { values: { pocglucose: 2.1 } });
  assert.equal(criticalFlag('pocglucose', 2.1), 'low');
});

test('lab order indication persists through creation, editing and repeated collections', async () => {
  const app = await fixture();
  try {
    const clinician = await app.as('demo-andres');
    const body = { patientId: maya, panelId: 'renal', timing: 'now', priority: 'routine', indication: 'Fever and RUQ pain', repeat: { every: 6, count: 2 } };
    for (const indication of [42, 'x'.repeat(1001), 'invalid\u0000text']) assert.equal((await clinician('/orders', 'POST', { ...body, indication })).status, 400);
    const created = await clinician('/orders', 'POST', body);
    assert.equal(created.status, 200);
    const orders = created.data.orders.filter(order => order.indication === body.indication);
    assert.equal(orders.length, 2);
    const update = { patientId: maya, testIds: orders[0].testIds, timing: 'now', priority: 'routine', expectedVersion: 1, indication: 'Updated clinical question' };
    for (const indication of [{}, 'x'.repeat(1001)]) assert.equal((await clinician(`/orders/${orders[0].id}`, 'PUT', { ...update, indication })).status, 400);
    assert.equal((await clinician(`/orders/${orders[0].id}`, 'PUT', update)).status, 200);
    const saved = (await clinician('/workspace')).data.orders;
    assert.equal(saved.find(order => order.id === orders[0].id).indication, update.indication);
    assert.equal(saved.find(order => order.id === orders[1].id).indication, body.indication);
    const workspace = (await clinician('/workspace')).data;
    assert.equal(getCareEvents(workspace.records.find(record => record.patient.id === maya), saved).find(event => event.orderId === orders[0].id).indication, update.indication);
  } finally { await app.close(); }
});

test('laboratory result cycle: status order, entry, release, critical value, amendment and acknowledgement', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), lab = await app.as('demo-anneli'), riley = await app.as('demo-rasmus');
    const mari = await app.as('demo-mari'), jamie = await app.as('demo-jaana'), kai = await app.as('demo-kai');
    let response = await alex('/orders', 'POST', { patientId: maya, panelId: 'renal', timing: 'now', priority: 'routine' });
    const order = response.data.orders[0], id = `order:${maya}:${order.id}`, route = `/lab-results/${encodeURIComponent(id)}`;
    const status = (caller, value, role = 'laboratory') => caller('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status: value }, role);

    // Status order: forward only, processing after receipt, release only through result entry.
    assert.equal((await status(lab, 'In progress')).status, 409, 'Processing needs a received specimen');
    assert.equal((await status(alex, 'Collected', 'clinician')).status, 200);
    assert.equal((await status(lab, 'In progress')).status, 409);
    const values = { sodium: 138, potassium: 6.8, creatinine: 80, urea: 6, egfr: 70 };
    assert.equal((await lab(`${route}/save`, 'POST', { patientId: maya, values, expectedVersion: 0 }, 'laboratory')).status, 409, 'Entry waits for the received specimen');
    assert.equal((await status(lab, 'Specimen received')).status, 200);
    assert.equal((await status(lab, 'Collected')).status, 409, 'Statuses do not move backwards');
    assert.equal((await status(lab, 'In progress')).status, 200);

    // Only the laboratory role enters and releases.
    assert.equal((await alex(`${route}/save`, 'POST', { patientId: maya, values, expectedVersion: 0 })).status, 403);
    assert.equal((await alex(`${route}/save`, 'POST', { patientId: maya, values, expectedVersion: 0 }, 'laboratory')).status, 403, 'A clinician cannot borrow the laboratory workspace');
    response = await lab(`${route}/save`, 'POST', { patientId: maya, values: { sodium: 138, potassium: 6.8 }, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200);
    assert.equal(response.data.labResults[0].status, 'Entered');
    let clinician = (await alex('/workspace')).data;
    assert.deepEqual(clinician.labResults, [], 'Unreleased entries stay in the laboratory');
    assert.equal(observation(clinician, `${id}:potassium`), undefined);
    assert.equal((await lab(`${route}/release`, 'POST', { patientId: maya, values: { sodium: 138 }, censored: { potassium: '<' }, expectedVersion: 1 }, 'laboratory')).status, 400, 'A < or > sign needs its value');
    assert.equal((await lab(`${route}/release`, 'POST', { patientId: maya, values, expectedVersion: 0 }, 'laboratory')).status, 409, 'Stale versions are refused');
    assert.equal((await status(lab, 'Released')).status, 409, 'The status select cannot release results');
    response = await lab(`${route}/release`, 'POST', { patientId: maya, values, expectedVersion: 1 }, 'laboratory');
    assert.equal(response.status, 200);
    assert.equal(response.data.staffUpdates.find(item => item.id === id).status, 'Released');

    // Released values use the recorded collection time, keeping the planned time separately.
    clinician = (await alex('/workspace')).data;
    const potassium = observation(clinician, `${id}:potassium`);
    const collectedAt = clinician.staffUpdates.find(item => item.id === id).collectedAt;
    assert.equal(Date.parse(collectedAt), Date.parse(clinician.now), 'Default collection uses the fixed clinical clock so the summary can show it immediately');
    assert.deepEqual([potassium.testId, potassium.value, potassium.time, potassium.encounterId, potassium.status], ['potassium', 6.8, collectedAt, 'current', 'Released']);
    let row = clinician.labResults[0];
    assert.equal(row.plannedAt, order.scheduledAt);
    assert.equal(criticalFlag('potassium', potassium.value), 'high');
    assert.equal(isAcknowledged({ sourceType: 'lab', sourceId: row.id, version: row.version }, clinician.acknowledgements), false, 'The banner stays until acknowledged');

    // Acknowledgement by doctors and residents of the patient's care team only.
    const acknowledge = { sourceType: 'lab', sourceId: id, comment: 'Repeat potassium ordered.' };
    assert.equal((await lab('/acknowledgements', 'POST', acknowledge, 'laboratory')).status, 403);
    assert.equal((await jamie('/acknowledgements', 'POST', acknowledge)).status, 403, 'Nurses do not acknowledge results');
    assert.equal((await kai('/acknowledgements', 'POST', acknowledge)).status, 403, 'Students do not acknowledge results');
    assert.equal((await mari('/acknowledgements', 'POST', acknowledge)).status, 403, 'Doctors outside the care team and the patient\'s ward do not acknowledge');
    assert.equal((await alex('/acknowledgements', 'POST', { ...acknowledge, sourceId: 'order:DEMO-2048:ORD-9999' })).status, 404);
    response = await alex('/acknowledgements', 'POST', acknowledge);
    assert.equal(response.status, 200);
    assert.deepEqual([response.data.acknowledgements[0].userId, response.data.acknowledgements[0].comment], ['demo-andres', 'Repeat potassium ordered.']);
    assert.ok(isAcknowledged({ sourceType: 'lab', sourceId: id, version: row.version }, response.data.acknowledgements));
    assert.equal((await riley('/acknowledgements', 'POST', acknowledge)).status, 409, 'One acknowledgement per result version');

    // Amendment keeps the earlier value and asks for a new acknowledgement.
    const amended = { ...values, potassium: 4.2 };
    assert.equal((await lab(`${route}/amend`, 'POST', { patientId: maya, values: amended, expectedVersion: row.version }, 'laboratory')).status, 400, 'An amendment needs a reason');
    assert.equal((await lab(`${route}/amend`, 'POST', { patientId: maya, values, reason: 'Haemolysed sample', expectedVersion: row.version }, 'laboratory')).status, 400, 'An amendment changes a value');
    assert.equal((await alex(`${route}/amend`, 'POST', { patientId: maya, values: amended, reason: 'Haemolysed sample', expectedVersion: row.version })).status, 403);
    response = await lab(`${route}/amend`, 'POST', { patientId: maya, values: amended, reason: 'Haemolysed sample', expectedVersion: row.version }, 'laboratory');
    assert.equal(response.status, 200);
    clinician = (await alex('/workspace')).data;
    row = clinician.labResults[0];
    assert.equal(row.status, 'Amended');
    assert.deepEqual([row.amendments[0].values.potassium, row.amendments[0].reason, row.amendments[0].by], [6.8, 'Haemolysed sample', 'Anneli Kõiv']);
    assert.deepEqual([observation(clinician, `${id}:potassium`).value, observation(clinician, `${id}:potassium`).status], [4.2, 'Amended']);
    assert.equal(isAcknowledged({ sourceType: 'lab', sourceId: id, version: row.version }, clinician.acknowledgements), false);
    const history = (await alex(`/patients/${maya}/history`)).data.history.filter(item => item.entityId === id);
    assert.deepEqual(history.slice(0, 4).map(item => item.action), ['result.amended', 'result.acknowledged', 'result.released', 'result.entered']);
    const amendment = history.find(item => item.action === 'result.amended');
    assert.deepEqual([amendment.before.values.potassium, amendment.after.values.potassium, amendment.canRevert], [6.8, 4.2, false]);
    const staleReview = await riley('/acknowledgements', 'POST', { sourceType: 'lab', sourceId: id, expectedVersion: row.version - 1 });
    assert.equal(staleReview.status, 409, 'An amendment cannot be acknowledged from an older review dialog');
    assert.equal(staleReview.data.currentVersion, row.version);
    assert.equal((await alex('/workspace')).data.acknowledgements.length, clinician.acknowledgements.length, 'A stale review records no acknowledgement');
    assert.equal((await riley('/acknowledgements', 'POST', { sourceType: 'lab', sourceId: id, expectedVersion: row.version })).status, 200, 'The amended version is acknowledged after reviewing it');

    // Reset clears results and acknowledgements.
    response = await alex('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual([response.data.labResults, response.data.acknowledgements], [[], []]);
    assert.equal(observation(response.data, `${id}:potassium`), undefined);
  } finally { await app.close(); }
});

test('antibody screens and ELHR text reports survive order, release, reload and amendment', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    const extra = sample ? [] : ['elhr-48404-8'];
    const placed = await alex('/orders', 'POST', { patientId: maya, testIds: ['ana', 'anca', 'crp', ...extra], timing: 'now', priority: 'routine' });
    assert.equal(placed.status, 200);
    const orders = placed.data.orders.slice(-(2 + extra.length));
    assert.deepEqual(orders.map(order => order.testIds.join()).sort(), ['ana,anca', 'crp', ...extra]);
    for (const order of orders.filter(order => !order.testIds.includes('crp'))) {
      const id = `order:${maya}:${order.id}`, route = `/lab-results/${encodeURIComponent(id)}`;
      const screen = order.testIds.includes('ana');
      assert.equal(order.labRoute, screen ? 'in-house' : 'external');
      const receive = { id, patientId: maya, role: 'laboratory', status: 'Specimen received' };
      assert.equal((await lab('/staff', 'POST', { ...receive, performingLabId: screen ? 'south' : 'unknown' }, 'laboratory')).status, 400);
      assert.equal((await alex('/staff', 'POST', { ...receive, status: 'Collected', performingLabId: 'south' })).status, 400);
      const qualitative = screen ? { ana: 'Positive', anca: 'Negative' } : { [extra[0]]: 'See attached interpretation <demo>' };
      const body = { patientId: maya, expectedVersion: 0 };
      assert.equal((await lab('/staff', 'POST', { ...receive, ...(screen ? {} : { performingLabId: 'south' }) }, 'laboratory')).status, 200);
      assert.equal((await lab('/staff', 'POST', { ...receive, status: 'In progress', performingLabId: 'north' }, 'laboratory')).status, 400);
      for (const invalid of [{ values: { ana: 1 } }, { qualitative: { ana: 'Positive' } }, { qualitative: { ...qualitative, hb: 'Positive' } }])
        assert.equal((await lab(route + '/release', 'POST', { ...body, ...invalid }, 'laboratory')).status, 400);
      assert.equal((await lab(route + '/release', 'POST', { ...body, qualitative }, 'laboratory')).status, 200);
      const data = (await alex('/workspace')).data;
      const row = data.labResults.find(row => row.id === id);
      assert.deepEqual(row.qualitative, qualitative);
      if (!screen) {
        assert.ok(data.catalogueSelections.laboratory.some(([code]) => code === '48404-8'));
        assert.equal(data.staffUpdates.find(item => item.id === id).performingLabId, 'south');
        assert.equal(row.external.labId, 'south');
        assert.equal(qualitativeObservations(data.labResults, maya).find(item => item.resultId === id).source, row.external.lab);
      } else assert.equal(row.external, undefined);
      assert.equal(qualitativeObservations(data.labResults, maya).filter(item => item.resultId === id).length, order.testIds.length);
      assert.equal(qualitativeObservations(data.labResults, 'another').length, 0);
      assert.equal(qualitativeObservations([{ ...row, status: 'Entered' }], maya).length, 0);
      const entries = (await alex('/fhir/Observation?patient=' + maya)).data.entry;
      const obs = entries.find(({ resource }) => resource.code.coding.some(c => c.code === (screen ? '8061-4' : '48404-8')))?.resource;
      assert.equal(obs.valueString, qualitative[order.testIds[0]]);
      assert.equal(obs.performer?.[0]?.display, row.external?.lab);
      assert.equal(obs.valueQuantity, undefined);
      const revised = { ...qualitative, [order.testIds[0]]: screen ? 'Equivocal' : 'Revised demo report' };
      const changed = await lab(route + '/amend', 'POST', { ...body, expectedVersion: 1, qualitative: revised, reason: 'Corrected result' }, 'laboratory');
      assert.equal(changed.status, 200);
      assert.deepEqual(changed.data.labResults.find(item => item.id === id).amendments[0].qualitative, qualitative);
      assert.deepEqual(changed.data.labResults.find(item => item.id === id).external, row.external);
    }
  } finally { await app.close(); }
});

test('pathology specimens get a signed report and seeded lab events can be resulted', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    // A pathology specimen chosen with other tests is saved as its own order.
    let response = await alex('/orders', 'POST', { patientId: maya, testIds: ['histology', 'crp'], timing: 'now', priority: 'routine' });
    assert.deepEqual(response.data.orders.slice(-2).map(item => item.testIds.join()).sort(), ['crp', 'histology']);
    const order = response.data.orders.find(item => item.testIds.join() === 'histology'), id = `order:${maya}:${order.id}`, route = `/lab-results/${encodeURIComponent(id)}/release`;
    assert.deepEqual([order.label, order.specimen], ['Histology', 'Tissue · formalin']);
    for (const value of ['Specimen received', 'In progress']) assert.equal((await lab('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status: value }, 'laboratory')).status, 200);
    const report = { specimen: 'Gastric antrum biopsies ×2', macroscopy: 'Two fragments, 2 and 3 mm.', microscopy: 'Mild chronic gastritis. No dysplasia.', conclusion: 'Chronic gastritis. Fictional demo report.' };
    assert.equal((await lab(route, 'POST', { patientId: maya, values: { histology: 1 }, expectedVersion: 0 }, 'laboratory')).status, 400);
    assert.equal((await lab(route, 'POST', { patientId: maya, report: { ...report, conclusion: '' }, expectedVersion: 0 }, 'laboratory')).status, 400, 'Signing needs every section');
      assert.equal((await lab(route, 'POST', { patientId: maya, report, snomedCodes: ['000009'], expectedVersion: 0 }, 'laboratory')).status, 400);
    response = await lab(route, 'POST', { patientId: maya, report, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200);
    const clinician = (await alex('/workspace')).data;
    assert.deepEqual(clinician.labResults[0].report, report);
    assert.equal(clinician.records.find(record => record.patient.id === maya).observations.some(item => item.resultId === id), false, 'Reports are not numeric observations');
    assert.equal((await alex('/acknowledgements', 'POST', { sourceType: 'lab', sourceId: id })).status, 200, 'Pathology goes through the same acknowledgement');

    // The seeded renal order is resulted at its planned collection time.
    const seeded = `event:${maya}:event-renal-order`;
    for (const value of ['Specimen received', 'In progress']) assert.equal((await lab('/staff', 'POST', { id: seeded, patientId: maya, role: 'laboratory', status: value }, 'laboratory')).status, 200);
    response = await lab(`/lab-results/${encodeURIComponent(seeded)}/release`, 'POST', { patientId: maya, values: { sodium: 139, potassium: 4.1, creatinine: 74, urea: 5.2, egfr: 72 }, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200);
    assert.equal(observation((await alex('/workspace')).data, `${seeded}:sodium`).time, '2026-12-04T12:00:00+02:00');
  } finally { await app.close(); }
});

test('critical result phone notifications retain read-back and schedule the named duty doctor', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    let response = await doctor('/orders', 'POST', { patientId: maya, testIds: ['potassium'], timing: 'now', priority: 'urgent' });
    const order = response.data.orders.at(-1), id = `order:${maya}:${order.id}`;
    await doctor('/staff', 'POST', { patientId: maya, role: 'laboratory', id, status: 'Collected' });
    await lab('/staff', 'POST', { patientId: maya, role: 'laboratory', id, status: 'Specimen received' }, 'laboratory');
    await lab('/staff', 'POST', { patientId: maya, role: 'laboratory', id, status: 'In progress' }, 'laboratory');
    response = await lab(`/lab-results/${encodeURIComponent(id)}/release`, 'POST', { patientId: maya, values: { potassium: 6.9 }, expectedVersion: 0 }, 'laboratory');
    const result = response.data.labResults.find(row => row.id === id);
    assert.equal(result.escalation.userId, 'demo-siim');
    assert.equal(Date.parse(result.escalation.dueAt) - Date.parse(result.releasedAt), 30 * 60000);
    assert.equal((await doctor(`/lab-results/${encodeURIComponent(id)}/phone`, 'POST', { recipient: 'Ward doctor', at: result.releasedAt, readBack: true })).status, 403);
    response = await lab(`/lab-results/${encodeURIComponent(id)}/phone`, 'POST', { recipient: 'Ward doctor', at: result.releasedAt, readBack: true }, 'laboratory');
    assert.equal(response.status, 200);
    const called = response.data.labResults.find(row => row.id === id);
    assert.equal(called.version, result.version, 'Phone documentation does not invalidate clinical acknowledgement');
    assert.equal(called.phoneCalls[0].readBack, true);
    assert.equal(called.phoneCalls[0].recipient, 'Ward doctor');
  } finally { await app.close(); }
});

test('critical escalation grants only the named duty doctor access to acknowledgement after its due time', () => {
  const context = { teams: [], assignments: [] }, doctor = { id: 'demo-siim', role: 'doctor' };
  const row = { patientId: maya, escalation: { userId: doctor.id, dueAt: '2026-12-04T08:00:00Z' } };
  assert.equal(escalationDue(row, '2026-12-04T07:59:00Z'), false);
  assert.equal(mayAcknowledge(doctor, maya, context, row), true);
  assert.equal(mayAcknowledge({ id: 'demo-eleri', role: 'doctor' }, maya, context, row), false);
  assert.equal(mayAcknowledge(doctor, 'DEMO-2051', context, row), false);
  assert.equal(mayAcknowledge(doctor, maya, context, { ...row, escalation: { ...row.escalation, dueAt: '2026-12-05T08:00:00Z' } }), false);
});

test('results release with the entered analytes when the others are marked not done', () => {
  // Blank panel analytes are not reported rather than forced to "not done".
  assert.deepEqual(draftResult(['hb', 'wbc'], { values: { hb: 120 } }, true), { values: { hb: 120 } });
  assert.deepEqual(draftResult(['hb', 'wbc'], { values: { hb: 120 }, notDone: ['wbc'] }, true), { values: { hb: 120 }, notDone: ['wbc'] });
  assert.throws(() => draftResult(['hb', 'wbc'], { values: { hb: 120, wbc: 5 }, notDone: ['wbc'] }, true), /not done/);
});

test('partial results publish entered values while handover waits for the remaining analyses', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    let response = await doctor('/orders', 'POST', { patientId: maya, panelId: 'renal', timing: 'now', priority: 'routine' });
    assert.equal(response.status, 200);
    const order = response.data.orders[0], id = `order:${maya}:${order.id}`, route = `/lab-results/${encodeURIComponent(id)}`;
    response = await doctor('/care-transitions', 'POST', { patientId: maya, kind: 'Pending result', orderId: order.id, responsibleId: 'demo-andres', dueAt: new Date(Date.parse(demoNow) + 86400000).toISOString(), reason: 'Review outstanding renal tests' });
    assert.equal(response.status, 200);
    const followUp = response.data.careTransitions.rows.find(row => row.orderId === order.id);
    for (const [status, call, role] of [['Collected', doctor, 'clinician'], ['Specimen received', lab, 'laboratory']]) {
      assert.equal((await call('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status }, role)).status, 200);
    }
    const result = (action, changes, call = lab, role = 'laboratory') => call(`${route}/${action}`, 'POST', { patientId: maya, expectedVersion: 0, values: { sodium: 138 }, ...changes }, role);
    assert.equal((await result('release', { pending: ['potassium'], notDone: ['potassium'] })).status, 400);
    assert.equal((await result('release', { pending: ['sodium'] })).status, 400);
    assert.equal((await result('release', { pending: ['potassium'] }, doctor, 'clinician')).status, 403);
    response = await result('release', { pending: ['potassium', 'creatinine'], notDone: ['urea'] });
    assert.equal(response.status, 200);
    const completionNotices = data => data.outbox.filter(item => item.orderId === order.id && item.event === 'Laboratory order completed');
    assert.equal(completionNotices(response.data).length, 0);
    let workspace = (await doctor('/workspace')).data;
    let row = workspace.labResults.find(row => row.id === id);
    assert.deepEqual([row.pending, row.notDone], [['potassium', 'creatinine'], ['urea']]);
    assert.equal(workspace.staffUpdates.find(item => item.id === id).status, 'Partially released');
    assert.equal(observation(workspace, `${id}:sodium`).value, 138);
    assert.equal(observation(workspace, `${id}:potassium`), undefined);
    assert.equal(workspace.careTransitions.rows.find(row => row.id === followUp.id).resultReady, undefined);
    const detail = resultDetail(row, { h, num: String, stamp: String, acknowledgements: [] }, { acknowledge: false });
    assert.match(detail, /Partially released.*Pending analyses.*Omitted analytes/);
    const review = orders => resultDetail(row, { h, num: String, stamp: String, acknowledgements: [], orders }, { acknowledge: false });
    assert.match(review([order]), /Ordered specimen.*serum/i);
    assert.doesNotMatch(review([{ ...order, patientId: 'OTHER' }]), /Ordered specimen/);
    assert.match(review([{ ...order, specimen: '<test>' }]), /&lt;test&gt;/);
    assert.equal((await doctor(`/orders/${order.id}/cancel`, 'POST', { reason: 'Withdraw order' })).status, 409);
    assert.equal((await result('amend', { expectedVersion: 1, notDone: ['urea'] })).status, 400);
    assert.equal((await result('amend', { expectedVersion: 0, values: { sodium: 138, potassium: 4 } })).status, 409);
    assert.equal((await result('amend', { expectedVersion: 1, values: { sodium: 139, potassium: 4 }, pending: ['creatinine'] })).status, 400);
    response = await result('amend', { expectedVersion: 1, values: { sodium: 138, potassium: 4 }, pending: ['creatinine'], notDone: ['urea'] });
    assert.equal(response.status, 200);
    assert.equal(completionNotices(response.data).length, 0);
    assert.equal(response.data.staffUpdates.find(item => item.id === id).status, 'Partially released');
    response = await result('amend', { expectedVersion: 2, values: { sodium: 138, potassium: 4 }, notDone: ['urea', 'creatinine'] });
    assert.equal(response.status, 200);
    assert.equal(completionNotices(response.data).length, 1);
    workspace = (await doctor('/workspace')).data;
    row = workspace.labResults.find(row => row.id === id);
    assert.equal(row.pending, undefined);
    assert.deepEqual(row.amendments.map(item => item.pending), [['potassium', 'creatinine'], ['creatinine']]);
    assert.deepEqual(row.notDone, ['urea', 'creatinine']);
    assert.equal(workspace.staffUpdates.find(item => item.id === id).status, 'Released');
    assert.equal(observation(workspace, `${id}:potassium`).value, 4);
    assert.equal(workspace.careTransitions.rows.find(row => row.id === followUp.id).resultReady, true);
  } finally { await app.close(); }
});

test('late specimen collection is the result and trend time, separate from the planned time', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli');
    let response = await doctor('/orders', 'POST', { patientId: maya, testIds: ['potassium'], timing: 'scheduled', scheduledAt: '2026-12-04T12:00:00+02:00', priority: 'routine' });
    assert.equal(response.status, 200);
    const order = response.data.orders.at(-1), id = `order:${maya}:${order.id}`;
    assert.equal((await doctor('/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-04T13:00', expectedVersion: 0 })).status, 200);
    response = await nurse('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status: 'Collected' });
    assert.equal(response.status, 200);
    const collectedAt = response.data.staffUpdates.find(item => item.id === id).collectedAt;
    for (const status of ['Specimen received', 'In progress']) assert.equal((await lab('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status }, 'laboratory')).status, 200);
    assert.equal((await doctor('/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-04T14:00', expectedVersion: 1 })).status, 200);
    response = await lab(`/lab-results/${encodeURIComponent(id)}/release`, 'POST', { patientId: maya, values: { potassium: 5 }, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200);
    const row = response.data.labResults.find(item => item.id === id);
    assert.equal(row.time, collectedAt);
    assert.equal(row.collectedAt, collectedAt);
    assert.equal(Date.parse(row.plannedAt), Date.parse(order.scheduledAt));
    assert.equal(new Date(row.time).getUTCHours(), 11, '13:00 Tallinn specimen time');
    assert.equal(new Date(row.releasedAt).getUTCHours(), 12, '14:00 Tallinn release time');
    assert.equal(observation((await doctor('/workspace')).data, `${id}:potassium`).time, collectedAt);
    // Older releases stored only the planned time; the saved collection remains authoritative.
    const legacy = new PostgresDatabase(app.databasePath);
    try { legacy.prepare("UPDATE lab_results SET data=(jsonb_set(data::jsonb,'{time}',to_jsonb(?::text))-'collectedAt'-'plannedAt')::text WHERE id=?").run(order.scheduledAt, id); } finally { legacy.close(); }
    const migrated = (await doctor('/workspace')).data;
    assert.equal(migrated.labResults.find(item => item.id === id).time, collectedAt);
    assert.equal(observation(migrated, `${id}:potassium`).time, collectedAt);
  } finally { await app.close(); }
});

test('result owners, acknowledging on behalf and critical imaging recipients', () => {
  const records = [{ patient: { id: 'P1' }, encounters: [{ type: 'Inpatient', status: 'Active', responsible: 'Helen Vaher', responsibleUserId: 'helen' }] }];
  const context = { records, orders: [{ id: 'O1', requester: 'Jaana Ilves', requesterRole: 'nurse' }, { id: 'O2', requester: 'Rasmus Kuusk', requesterRole: 'resident' }], imagingOrders: [{ id: 'I1', requesterId: 'rasmus' }], people: [] };
  assert.equal(resultOwner({ patientId: 'P1', orderId: 'O1', critical: true }, context), 'Helen Vaher', 'a nurse-placed order reports to the responsible doctor');
  assert.equal(resultOwner({ patientId: 'P1', orderId: 'O2', critical: true }, context), 'Rasmus Kuusk', 'a doctor orderer still acts first on a critical result');
  assert.equal(mayAcknowledgeOnBehalf({ id: 'x', role: 'resident' }, 'P1', { patientId: 'P1', critical: true }), true, 'the covering resident acknowledges on behalf');
  assert.equal(mayAcknowledgeOnBehalf({ id: 'x', role: 'resident' }, 'P1', { patientId: 'P1' }), false, 'routine results stay with the care team');
  assert.equal(mayAcknowledgeOnBehalf({ id: 'x', role: 'nurse' }, 'P1', { patientId: 'P1', critical: true }), false);
  assert.deepEqual(criticalImagingRecipients({ patientId: 'P1', imagingOrderId: 'I1' }, context), ['rasmus', 'helen']);
  assert.deepEqual(criticalImagingRecipients({ patientId: 'P1', imagingOrderId: 'I9', requester: 'Nobody' }, context), ['helen']);
});

test('result entry rules: group and screen, censored values, calculated eGFR, actual step times and ward acknowledgement', () => {
  assert.throws(() => draftResult(['groupscreen'], { groupScreen: { bloodGroup: 'A+' } }, true), /blood group and the antibody screen/);
  assert.equal(notifiable({ groupScreen: { antibodyScreen: 'Positive' } }), true);
  // A value outside the measuring range keeps its sign and is flagged only on its own side.
  assert.deepEqual(typedNumber('< 1'), ['<', 1]);
  assert.throws(() => draftResult(['crp'], { values: { crp: 1 }, censored: { crp: '≤' } }, true), /< or >/);
  assert.equal(resultFlag('crp', 10, { censored: { crp: '<' } }), '');
  assert.equal(resultFlag('crp', 5, { censored: { crp: '>' } }), 'high');
  assert.equal(resultFlag('plt', 150, { censored: { plt: '<' } }), 'low');
  assert.equal(resultFlag('gentamicin', 2.3), 'high', 'the trough target is below 2 mg/L');
  assert.deepEqual(phonedContent({ values: { hb: 63, plt: 140 } }), { values: { hb: 63 } }, 'the call reads out the critical values');
  const patient = { sex: 'Female', dob: '1968-04-17' };
  assert.equal(egfrFrom(80, { sex: 'Male', age: 60 }), 97, 'CKD-EPI 2021');
  assert.equal(draftResult(['creatinine', 'egfr'], { values: { creatinine: 600 } }, true, patient).values.egfr, egfrFrom(600, patient), 'a blank eGFR is calculated');
  assert.equal(draftResult(['creatinine', 'egfr'], { values: { creatinine: 600, egfr: 9 } }, true, patient).values.egfr, 9, 'a typed eGFR stays');
  assert.throws(() => actualTime(minutesAgo(-30), demoNow), /not in the future/);
  assert.throws(() => actualTime(minutesAgo(25 * 60), demoNow), /late-entry reason/);
  assert.equal(actualTime(minutesAgo(10 * 24 * 60), demoNow, null, 'Outpatient sample received late'), minutesAgo(10 * 24 * 60));
  assert.throws(() => actualTime(minutesAgo(31 * 24 * 60), demoNow, null, 'late'), /30 days/);
  assert.throws(() => actualTime(minutesAgo(30), demoNow, minutesAgo(10)), 'not before the previous step');
  // A doctor assigned to the patient's ward acknowledges a critical result, not a routine one.
  const context = { teams: [], assignments: [], records: [{ patient: { id: 'P1', location: { ward: 'Ward 4B' } } }] };
  const wardDoctor = { id: 'demo-x', role: 'doctor', wardId: '4b', wardAssigned: true };
  assert.equal(mayAcknowledge(wardDoctor, 'P1', context, { patientId: 'P1', critical: true }), true);
  assert.equal(mayAcknowledge(wardDoctor, 'P1', context, { patientId: 'P1', critical: false }), false);
  assert.equal(mayAcknowledge({ ...wardDoctor, wardId: '3a' }, 'P1', context, { patientId: 'P1', critical: true }), false);
  assert.equal(mayAcknowledge({ ...wardDoctor, wardAssigned: false }, 'P1', context, { patientId: 'P1', critical: true }), false, 'a default ward is not an assignment');
});

test('newborn bilirubin limits follow gestation and age at collection; pregnancy ranges follow the trimester', () => {
  const dob = '2026-12-01', birthTime = tallinnTimeToISO(dob + 'T09:00');
  const takenAt = hours => new Date(Date.parse(birthTime) + hours * 3600000).toISOString();
  const baby = { patient: { id: 'TEST-NB', dob }, specialties: [{ kind: 'newborn', values: { gestationalWeeks: 32 }, birth: { birthTime } }] };
  assert.deepEqual(bilirubinThresholds(32, 36), { high: 130, exchange: 200 });
  assert.deepEqual(bilirubinThresholds(38, 3), { high: 112.5, exchange: 125 }, 'between table points');
  for (const [weeks, hours] of [[22, 36], [40, -1], [41, 336], [null, 24]]) assert.equal(bilirubinThresholds(weeks, hours), null);
  const ref = entryReference({ records: [baby] }, { patientId: 'TEST-NB', time: takenAt(12), collectedAt: takenAt(36) }, 'cobas', 'bilirubin');
  assert.deepEqual([ref.hours, ref.weeks, ref.high, ref.exchange], [36, 32, 130, 200], 'age at collection');
  const row = (value, sign) => ({ values: { bilirubin: value }, references: { bilirubin: ref }, censored: { bilirubin: sign } });
  assert.deepEqual([notifiable(row(130)), notifiable(row(131)), isCritical(row(200)), isCritical(row(200, '>')), isCritical(row(201))], [false, true, false, true, true]);
  const unknown = referenceFor('bilirubin', 'cobas', baby.patient, [], takenAt(10), []);
  assert.equal(unknown.needsGestation, true);
  assert.equal(resultFlag('bilirubin', 100, { references: { bilirubin: unknown } }), '', 'no flag without the gestation');
  const mother = { sex: 'Female', dob: '1997-08-03' }, pregnancy = { kind: 'pregnancy', status: 'Active', values: { lmp: dob } };
  const day = offset => tallinnTimeToISO(addDays(dob, offset) + 'T12:00');
  const range = (offset, specialties = [pregnancy]) => referenceFor('hb', 'cobas', mother, [], day(offset), specialties);
  assert.deepEqual([97, 98, 195, 196].map(offset => range(offset).trimester), [1, 2, 2, 3]);
  assert.equal(range(196).low, 95);
  assert.equal(range(196, [{ ...pregnancy, status: 'Closed' }]).trimester, undefined);
  assert.equal(range(196, [pregnancy, { kind: 'birth', values: { birthTime: day(196) } }]).trimester, undefined);
});

test('chart order detail follows collection, intake and processing without changing the order or a different patient', () => {
  const event = { type: 'laboratory', patientId: maya, orderId: 'ORD-FICTION', status: 'Ordered', detail: 'Awaiting collection', time: minutesAgo(25) };
  for (const status of ['Collected', 'Specimen received', 'In progress', 'Released', 'Cancelled']) {
    const current = workflowEvent(event, { patientId: maya, status, collectedAt: minutesAgo(15) });
    assert.equal(current.detail, status);
    assert.equal(current.time, minutesAgo(15));
    assert.equal(current.status, status === 'Released' ? 'Done' : status === 'Cancelled' ? 'Cancelled' : 'Result pending');
  }
  assert.equal(workflowEvent(event, { patientId: 'OTHER', status: 'Collected' }), event);
  assert.equal(workflowEvent(event, undefined), event);
  assert.equal(event.detail, 'Awaiting collection');
  const surgicalSpecimen = { container: 'C1', site: 'Colon', side: 'Right', material: 'Tissue <sample>' };
  const rendered = specimenText({ specimenType: 'Tissue · formalin', surgicalSpecimen });
  assert.ok(rendered.includes('C1 · Colon · ') && rendered.endsWith('Tissue <sample>'));
});

test('laboratory steps keep their actual times, one draw is received at once, and censored values and doctor messages reach the chart', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli'), nurse = await app.as('demo-jaana');
    const place = async body => `order:${maya}:${(await doctor('/orders', 'POST', { patientId: maya, timing: 'now', priority: 'routine', ...body })).data.orders.at(-1).id}`;
    const step = (id, body, caller = lab, role = 'laboratory') => caller('/staff', 'POST', { id, patientId: maya, role: 'laboratory', ...body }, role);
    const result = (id, action, body) => lab(`/lab-results/${encodeURIComponent(id)}/${action}`, 'POST', { patientId: maya, ...body }, 'laboratory');
    const update = (response, id) => response.data.staffUpdates.find(item => item.id === id);
    const renal = await place({ panelId: 'renal' }), crp = await place({ testIds: ['crp'] }), coag = await place({ panelId: 'coag' }), tsh = await place({ testIds: ['tsh'] });

    assert.equal((await step(renal, { status: 'Collected', at: minutesAgo(-5) }, doctor, 'clinician')).status, 400, 'not in the future');
    assert.equal((await step(renal, { status: 'Collected', at: minutesAgo(25) }, doctor, 'clinician')).status, 200);
    assert.equal((await step(renal, { status: 'Specimen received', at: minutesAgo(30) })).status, 400, 'not before collection');
    let response = await step(renal, { status: 'Specimen received', at: minutesAgo(10) });
    assert.deepEqual([update(response, renal).collectedAt, update(response, renal).receivedAt], [minutesAgo(25), minutesAgo(10)]);
    const values = { sodium: 133, potassium: 4.2, creatinine: 80, urea: 6, egfr: 70 };
    assert.equal((await result(renal, 'save', { values, expectedVersion: 0, at: minutesAgo(15) })).status, 400, 'analysis not before receipt');
    response = await result(renal, 'save', { values, expectedVersion: 0, at: minutesAgo(5) });
    assert.deepEqual([update(response, renal).status, update(response, renal).at], ['In progress', minutesAgo(5)]);

    // A collection on the wrong order is undone with a reason until the laboratory receives it.
    await step(tsh, { status: 'Collected' }, doctor, 'clinician');
    assert.equal((await step(tsh, { status: 'Awaiting collection' }, doctor, 'clinician')).status, 400, 'a reason is required');
    response = await step(tsh, { status: 'Awaiting collection', reason: 'Recorded on the wrong order' }, doctor, 'clinician');
    assert.deepEqual([update(response, tsh).status, update(response, tsh).collectedAt, update(response, tsh).history.at(-1).reason], ['Awaiting collection', undefined, 'Recorded on the wrong order']);
    await step(tsh, { status: 'Collected' }, doctor, 'clinician');
    await step(tsh, { status: 'Specimen received' });
    assert.equal((await step(tsh, { status: 'Awaiting collection', reason: 'Wrong order' }, doctor, 'clinician')).status, 409, 'after receipt the laboratory handles it');

    // Receipt of one draw records its other orders too; a wrong item undoes the whole step.
    const receive = (sameDraw, caller = lab, role = 'laboratory') => step(crp, { status: 'Specimen received', at: minutesAgo(10), sameDraw }, caller, role);
    assert.equal((await receive([coag, 'order:DEMO-2051:ORD-9999'])).status, 404);
    assert.equal((await receive([coag], doctor, 'clinician')).status, 403);
    const tissue = await place({ testIds: ['histology'], surgicalSpecimen: { site: 'Colon', side: 'Right', container: 'C1', material: 'Resection' } });
    assert.equal((await receive([tissue])).status, 400, 'A tissue container cannot be received as part of a blood draw');
    assert.equal((await step(tissue, { status: 'Specimen received', sameDraw: [crp] })).status, 400, 'The same applies when starting from tissue');
    assert.equal((await step(tissue, { status: 'Specimen received' })).status, 200, 'A separate handover still works');
    response = await receive([coag]);
    assert.deepEqual([crp, coag].map(id => update(response, id).receivedAt), [minutesAgo(10), minutesAgo(10)]);

    // "<1" keeps its sign in the chart; an amendment can remove it.
    assert.equal((await result(crp, 'release', { values: { crp: 1 }, censored: { crp: '=' }, expectedVersion: 0 })).status, 400);
    assert.equal((await result(crp, 'release', { values: { crp: 1 }, censored: { crp: '<' }, expectedVersion: 0 })).status, 200);
    const observation = (await doctor('/workspace')).data.records.find(record => record.patient.id === maya).observations.find(item => item.resultId === crp);
    assert.deepEqual([observation.value, observation.censored], [1, '<']);
    response = await result(crp, 'amend', { values: { crp: 1 }, expectedVersion: 1, reason: 'Measured within range' });
    const amended = response.data.labResults.find(item => item.id === crp);
    assert.deepEqual([amended.censored, amended.amendments[0].censored], [undefined, { crp: '<' }]);

    // The laboratory messages the ordering doctor about a result needing action; nobody else sees it.
    assert.equal((await result(coag, 'release', { values: { inr: 1.1 }, expectedVersion: 0 })).status, 200);
    const message = `/lab-results/${encodeURIComponent(coag)}/message`;
    assert.equal((await doctor(message, 'POST', { text: 'Check INR' })).status, 403);
    assert.equal((await lab(message, 'POST', { text: '' }, 'laboratory')).status, 400);
    assert.equal((await lab(message, 'POST', { text: 'INR sample clotted, please repeat.', urgent: true }, 'laboratory')).status, 200);
    const data = (await doctor('/workspace')).data;
    const work = clinicalWorkItems({ records: data.records, state: data, user: data.currentUser, now: data.now }).filter(item => item.kind === 'message');
    assert.deepEqual(work.map(item => [item.label, item.detail, item.critical]), [['INR sample clotted, please repeat.', 'Anneli Kõiv', true]]);
    assert.equal(((await nurse('/workspace')).data.teamwork?.messages || []).length, 0);
  } finally { await app.close(); }
});

test('only the laboratory transcribes external results; invalid entries are refused and review stays with clinicians', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli');
    const path = '/lab-results/external', external = body => lab(path, 'POST', body, 'laboratory');
    const source = { patientId: maya, lab: 'Demo reference laboratory', time: minutesAgo(26 * 60) }, body = { ...source, values: { crp: 182, creatinine: 140 } };
    for (const actor of [doctor, nurse]) assert.equal((await actor(path, 'POST', body, 'laboratory')).status, 403);
    const restricted = (await lab('/workspace', 'GET', undefined, 'laboratory')).data.records.find(record => record.restricted);
    assert.equal((await external({ ...body, patientId: restricted.patient.id })).status, 403);
    for (const invalid of [{ ...body, lab: '' }, { ...body, time: minutesAgo(-30) }, { ...body, values: { unknown: 9 } }]) assert.equal((await external(invalid)).status, 400, JSON.stringify(invalid));
    const response = await external(body);
    assert.equal(response.status, 200, response.data.error);
    const row = response.data.labResults.find(item => item.external);
    assert.deepEqual([row.status, row.external.lab, row.time, row.orderId], ['Released', source.lab, source.time, null]);
    const crp = response.data.records.find(record => record.patient.id === maya).observations.find(item => item.id === `${row.id}:crp`);
    assert.deepEqual([crp.value, crp.external], [182, true]);
    assert.equal((await doctor('/acknowledgements', 'POST', { sourceType: 'lab', sourceId: row.id, expectedVersion: row.version })).status, 200);
  } finally { await app.close(); }
});

test('the laboratory cannot process a bedside gas the ward records; critical results ask for a call', async () => {
  const ok = response => { assert.equal(response.status, 200, JSON.stringify(response.data)); return response.data; };
  const abnormal = { values: { sodium: 133 } };
  assert.ok(notifiable(abnormal) && !callRequired(abnormal), 'Abnormal, not critical');
  assert.ok(callRequired({ values: { potassium: 7.1 } }) && callRequired({ qualitative: { flupcr: 'Positive' } }), 'Critical value or alert organism');
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli');
    const poc = ok(await doctor('/orders', 'POST', { patientId: maya, testIds: ['ph', 'pco2', 'po2'], material: 'Arterial blood', pointOfCare: true, timing: 'now', priority: 'urgent' })).orders.at(-1);
    const id = `order:${maya}:${poc.id}`;
    for (const body of [{ status: 'Specimen received' }, { status: 'Cancelled', reason: 'Haemolysed sample' }]) {
      const response = await lab('/staff', 'POST', { patientId: maya, role: 'laboratory', id, ...body }, 'laboratory');
      assert.deepEqual([response.status, response.data.error], [409, 'A bedside test is recorded on the ward.'], body.status);
    }
    const crp = ok(await doctor('/orders', 'POST', { patientId: maya, testIds: ['crp'], timing: 'now', priority: 'routine' })).orders.at(-1);
    assert.equal((await lab('/staff', 'POST', { patientId: maya, role: 'laboratory', id: `order:${maya}:${crp.id}`, status: 'Specimen received', sameDraw: [id] }, 'laboratory')).status, 409, 'Not through the same draw either');
    const released = ok(await nurse(`/lab-results/${encodeURIComponent(id)}/poc`, 'POST', { patientId: maya, wristband: maya, values: { ph: 7.31, pco2: 6.2, po2: 9.8 } }));
    assert.equal(released.labResults.find(row => row.id === id).status, 'Released');
  } finally { await app.close(); }
});

test('typed decimals are kept with a result and shown as entered', () => {
  assert.deepEqual(['6,0', '6.25', '<1', '12', ' 7,10 '].map(typedDecimals), [1, 2, 0, 0, 2]);
  assert.deepEqual(draftResult(['glucose', 'hct'], { values: { glucose: 6, hct: 0.28 }, decimals: { glucose: 1, hct: 2 } }), { values: { glucose: 6, hct: 28 }, decimals: { glucose: 1 } }, 'A haematocrit fraction stored in % drops its typed decimals');
  assert.deepEqual(draftResult(['glucose'], { values: { glucose: 6 } }), { values: { glucose: 6 } }, 'Older entries without decimals are unchanged');
  for (const decimals of [{ glucose: 1 }, { glucose: 0 }, { glucose: 7 }, { glucose: '1' }, { crp: 1 }, [1]]) {
    assert.throws(() => draftResult(['glucose'], { values: { glucose: 6.25 }, decimals }), /decimals/, JSON.stringify(decimals));
  }
  assert.equal(inLanguage('et', () => resultNumber(6, 1)), '6,0');
  assert.equal(resultNumber(6, undefined, String), '6', 'Without decimals the caller’s format applies');
  assert.equal(inLanguage('en', () => resultNumber(6.1, 2)), '6.10');
  const record = { observations: [{ id: 'G', testId: 'glucose', value: 6, decimals: 1, time: minutesAgo(10) }] };
  assert.equal(latestLabs(record, ['glucose'])[0].decimals, 1, 'Theatre readiness keeps the decimals');
  assert.match(inLanguage('et', () => todaysResultsText(record, (key, values) => key.replace(/\{(\w+)\}/g, (_, name) => values?.[name] ?? ''), demoNow)), / 6,0 mmol\/L/, 'Note text quotes the entered value');
});

test('results typed with the receipt save the status first, then the results, from one Save', () => {
  const calls = [], field = { dataset: { resultTest: 'glucose' }, value: '6,0' };
  const dialog = { querySelectorAll: selector => selector === '[data-result-test]' ? [field] : [], querySelector: () => null };
  const ctx = {
    item: { id: 'order:P:ORD-1', patientId: 'P', orderId: 'ORD-1', status: 'Collected' }, orders: [{ id: 'ORD-1', patientId: 'P', testIds: ['glucose'] }], records: [], labResults: [], dialog,
    readInputTime: () => assert.fail('The receipt time is the status step, not the analysis time'),
    saveStaffItem: then => calls.push(['staff', then]), saveChange: (route, body) => calls.push([route, body]),
  };
  assert.equal(handleLabClick({ dataset: { labResult: 'save' } }, ctx), true);
  assert.deepEqual(calls.map(([route]) => route), ['staff'], 'Nothing is written before the status is saved');
  calls[0][1]();
  assert.deepEqual(calls[1], ['lab-results/order%3AP%3AORD-1/save', { patientId: 'P', expectedVersion: 0, values: { glucose: 6 }, decimals: { glucose: 1 } }]);
  // The results save was refused after the receipt saved: the retry from the same form saves only the results.
  calls.length = 0;
  handleLabClick({ dataset: { labResult: 'save' } }, { ...ctx, item: { ...ctx.item, status: 'Specimen received' }, readInputTime: () => null });
  assert.deepEqual(calls, [['lab-results/order%3AP%3AORD-1/save', { patientId: 'P', expectedVersion: 0, values: { glucose: 6 }, decimals: { glucose: 1 } }]]);
});

test('the laboratory saves results straight after receipt and the entered decimals reach the chart', async () => {
  const ok = response => { assert.equal(response.status, 200, JSON.stringify(response.data)); return response.data; };
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    const order = ok(await doctor('/orders', 'POST', { patientId: maya, testIds: ['glucose'], timing: 'now', priority: 'routine' })).orders.at(-1);
    const id = `order:${maya}:${order.id}`, route = `/lab-results/${encodeURIComponent(id)}`;
    ok(await lab('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status: 'Specimen received', collectedBy: 'Ward nurse' }, 'laboratory'));
    assert.equal((await lab(`${route}/release`, 'POST', { patientId: maya, values: { glucose: 6.25 }, decimals: { glucose: 1 }, expectedVersion: 0 }, 'laboratory')).status, 400, 'Decimals that would round the value are refused');
    const saved = ok(await lab(`${route}/release`, 'POST', { patientId: maya, values: { glucose: 6 }, decimals: { glucose: 1 }, expectedVersion: 0 }, 'laboratory'));
    assert.deepEqual(saved.labResults.find(row => row.id === id).decimals, { glucose: 1 });
    assert.equal(saved.staffUpdates.find(row => row.id === id).status, 'Released');
    assert.equal(observation((await doctor('/workspace')).data, `${id}:glucose`).decimals, 1);
  } finally { await app.close(); }
});
