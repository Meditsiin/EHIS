import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { patientResources } from '../server/ehr-fhir.mjs';
import { resultTrend, entryReference, criticalFlag, resultFlag, resultReference, notifiable } from '../ehr/lab-results.js';

const patientId = 'DEMO-2048';
const values = { ph: 7.31, pco2: 6.7, po2: 4.8 };
const measurements = record => patientResources(record).filter(row => row.resourceType === 'Observation');
const code = item => item.code.coding.find(row => row.system === 'http://loinc.org')?.code;

test('blood gas sample type follows the order through bedside release, lab correction and export', async () => {
  for (const [material, codes, bedside] of [
    ['Venous blood', ['2746-6', '2021-4', '2705-2'], false],
    ['Capillary blood', ['2745-8', '2020-6', '2704-5'], true],
    ['Arterial blood', ['2744-1', '2019-8', '2703-7'], true],
  ]) {
    const app = await fixture();
    try {
      const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli'), nurse = await app.as('demo-jaana');
      const response = await doctor('/orders', 'POST', { patientId, material, testIds: Object.keys(values), timing: 'now', priority: 'urgent', ...(bedside ? { pointOfCare: true } : {}) });
      assert.equal(response.status, 200);
      const order = response.data.orders.at(-1);
      const id = 'order:' + patientId + ':' + order.id, route = '/lab-results/' + encodeURIComponent(id);
      const arterial = material === 'Arterial blood';
      const ref = entryReference({ orders: [order] }, { patientId, orderId: order.id }, 'cobas', 'po2');
      assert.equal(ref.low, arterial ? 10 : null);
      if (bedside) {
        assert.equal((await nurse(route + '/poc', 'POST', { patientId, wristband: patientId, values })).status, 200);
      } else {
        const status = (user, role, status) => user('/staff', 'POST', { id, patientId, role: 'laboratory', status }, role);
        assert.equal((await status(doctor, 'clinician', 'Collected')).status, 200);
        assert.equal((await status(lab, 'laboratory', 'Specimen received')).status, 200);
        const release = extra => lab(route + '/release', 'POST', { patientId, expectedVersion: 0, values, ...extra }, 'laboratory');
        assert.equal((await release({ material: 'Arterial blood' })).status, 400);
        assert.equal((await release()).status, 200);
        assert.equal((await lab(route + '/amend', 'POST', { patientId, expectedVersion: 1, values: { ...values, ph: 7.32 }, reason: 'Correct transcription' }, 'laboratory')).status, 200);
      }
      const workspace = (await doctor('/workspace')).data;
      const result = workspace.labResults.find(row => row.id === id);
      assert.equal(result.material, material);
      assert.equal(result.specimen, order.specimen);
      if (!bedside) {
        assert.equal(result.amendments[0].material, material);
        assert.equal(result.references.po2.unavailable, true);
      }
      assert.equal(notifiable(result), arterial);
      const record = workspace.records.find(row => row.patient.id === patientId);
      const observations = record.observations.filter(item => item.resultId === id);
      assert.equal(observations.length, 3);
      for (const item of observations) {
        assert.equal(item.material, material);
        assert.equal(item.specimen, order.specimen);
        assert.equal(resultTrend(item), arterial ? 'abnormal' : 'unknown');
        assert.equal(Boolean(resultFlag(item.testId, item.value, item)), arterial);
        const [resource] = measurements({ ...record, observations: [item], vitals: [] });
        assert.equal(resource.specimen.display, material);
        assert.equal(code(resource), codes[Object.keys(values).indexOf(item.testId)]);
        assert.equal(Boolean(resource.referenceRange), arterial);
        assert.equal(Boolean(resource.interpretation), arterial);
      }
      const unknown = { ...observations[0], material: undefined, specimen: 'Arterial blood', testId: 'po2' };
      assert.equal(code(measurements({ ...record, observations: [unknown], vitals: [] })[0]), undefined);
      assert.deepEqual(resultReference('po2', unknown), []);
      assert.equal(criticalFlag('po2', 4, unknown), '');
      assert.equal(criticalFlag('lactate', 5, result), 'high');
    } finally { await app.close(); }
  }
});
