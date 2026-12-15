import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { sample } from '../ehr/catalogue-data.js';
import { externalResultButton, qualitativeObservations, criticalFlag, draftResult, resultDetail, isAcknowledged, draftPocResult, mayAcknowledge, escalationDue, handleLabClick, changesSinceYesterday, resultOwner, mayAcknowledgeOnBehalf, criticalImagingRecipients } from '../ehr/lab-results.js';
import { draftOrder, getCareEvents } from '../ehr/model.js';
import { h, surgicalSpecimenText } from '../ehr/views.js';

const maya = 'DEMO-2048';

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
  assert.deepEqual([criticalFlag('potassium', 6.8), criticalFlag('potassium', 2.5), criticalFlag('potassium', 4), criticalFlag('hb', 65), criticalFlag('hb', 210), criticalFlag('alt', 900)], ['high', 'low', '', 'low', '', '']);
  const renal = ['sodium', 'potassium'];
  assert.deepEqual(draftResult(renal, { values: { sodium: 138 } }), { values: { sodium: 138 } }, 'A draft may be partial');
  assert.deepEqual(draftResult(renal, { values: { sodium: 138 } }, true), { values: { sodium: 138 } }, 'SIM14 1L2: blank analytes are not reported');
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
    const body = { patientId: maya, panelId: 'renal', timing: 'now', priority: 'routine', indication: 'SIM9: fever and RUQ pain', repeat: { every: 6, count: 2 } };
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
    // SIM12 1D13: a pathology specimen chosen with other tests is saved as its own order.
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
  // SIM14 1L2: blank panel analytes are not reported rather than forced to "not done".
  assert.deepEqual(draftResult(['hb', 'wbc'], { values: { hb: 120 } }, true), { values: { hb: 120 } });
  assert.deepEqual(draftResult(['hb', 'wbc'], { values: { hb: 120 }, notDone: ['wbc'] }, true), { values: { hb: 120 }, notDone: ['wbc'] });
  assert.throws(() => draftResult(['hb', 'wbc'], { values: { hb: 120, wbc: 5 }, notDone: ['wbc'] }, true), /not done/);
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

test('SIM13 4L6/1R2/5X2: result owners, acknowledging on behalf and critical imaging recipients', () => {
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
