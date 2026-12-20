import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { seedAdminConfig as config } from '../ehr/admin.js';
import { patientRecords } from '../ehr/model.js';
import { insuranceAt } from '../ehr/patient-case.js';
import { billingCoverage, copayRows, serviceRows, invoiceTotal } from '../ehr/billing.js';

const maya = patientRecords.find(item => item.patient.id === 'DEMO-2048');
const nora = patientRecords.find(item => item.patient.id === 'DEMO-2062');
const stay = maya.encounters.find(item => item.id === 'current');
const visitor = { name: 'Simo Proov', documentType: 'Passport', documentNumber: 'DEMO-EXAMPLE', country: 'FI', nationality: 'FI', dob: '1980-03-04', sex: 'Male', contact: { address: 'Proovi 1, Tallinn', phone: '+000 5550 0999', email: null, nextOfKin: null } };

test('automatic local lookup, evidence and payer selection', () => {
  assert.equal(insuranceAt(maya.patient).status, 'Insured');
  assert.equal(insuranceAt(nora.patient).status, 'Not insured');
  assert.equal(insuranceAt({ personalCode: 'TEMP-001' }), null);
  const foreign = { identityDocument: { number: maya.patient.personalCode }, personalCode: maya.patient.personalCode };
  assert.equal(insuranceAt(foreign), null);
  assert.equal(insuranceAt({ ...foreign, personalCode: nora.patient.personalCode }).status, 'Not insured');
  assert.equal(billingCoverage(maya.patient, stay, config).payerId, 'payer-hif');
  assert.equal(billingCoverage(nora.patient, stay, config).payerId, 'patient');
  const policy = { insurer: 'Northwind Insurance (demo)', policy: 'DEMO-POLICY', validUntil: '2027-01-01' };
  const payer = validUntil => billingCoverage({ ...foreign, otherInsurance: [{ ...policy, validUntil }] }, stay, config).payerId;
  assert.equal(payer(policy.validUntil), 'payer-northwind');
  assert.equal(payer('2025-01-01'), 'patient');
  // A valid EHIC is billed to the health insurance fund as necessary care; an expired card is not used.
  const ehic = { kind: 'EHIC', insurer: 'Kela', policy: '80246-DEMO-0042', validUntil: '2027-12-31' };
  const card = more => billingCoverage({ id: 'P2', otherInsurance: [{ ...ehic, ...more }] }, stay, { payers: [] });
  assert.deepEqual([card().payerId, card().funding, card().reference], ['payer-hif', 'ehic', ehic.policy]);
  assert.equal(card({ validUntil: '2020-01-01' }).funding, undefined);
});

test('adult ward fees exclude ICU before counting ten days, exempt children, maternity and uninsured stays', () => {
  const fees = (record, options = {}) => copayRows(serviceRows(record, 'current', { config, ...options }), options.config || config);
  const rows = fees(maya);
  assert.equal(rows.length, 10);
  assert.equal(invoiceTotal(rows), 50);
  assert.equal(rows.at(-1).date, '2026-11-22');
  assert.ok(!rows.some(row => row.date >= '2026-11-17' && row.date <= '2026-11-20'));
  const services = config.services.map(s => s.id === 'copay-bedday' ? { ...s, price: 99 } : s);
  assert.equal(invoiceTotal(fees(maya, { config: { ...config, services } })), 50);
  assert.deepEqual(fees({ ...maya, patient: { ...maya.patient, dob: '2010-01-01' } }), []);
  assert.deepEqual(fees({ ...maya, specialties: [{ encounterId: 'current', kind: 'birth', status: 'Signed' }] }), []);
  assert.deepEqual(fees({ ...maya, patient: nora.patient }), []);
  assert.deepEqual(fees({ ...maya, patient: { ...maya.patient, personalCode: null } }), []);
});

test('foreign self-pay, verified entitlement and emergency care use different billing paths', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const registered = await doctor('/patients', 'POST', visitor);
    assert.equal(registered.status, 200, registered.data.error);
    const patientId = registered.data.registeredPatientId;
    const admitted = await doctor('/patients/' + patientId + '/encounters', 'POST', { type: 'Inpatient', ward: 'Ward 4B', bed: null, reason: 'Observation', responsibleUserId: 'demo-andres' });
    assert.equal(admitted.status, 200, admitted.data.error);
    const encounterId = admitted.data.records.find(r => r.patient.id === patientId).encounters.at(-1).id;
    const send = extra => doctor('/billing/invoices', 'POST', { patientId, encounterId, payerId: 'payer-hif', kind: 'Invoice', ...extra });
    assert.equal((await send({})).status, 400);
    assert.equal((await send({ funding: 'invalid' })).status, 400);
    assert.equal((await send({ funding: 'ehic' })).status, 400);
    assert.equal((await send({ funding: 'urgent', payerId: 'patient' })).status, 400);
    assert.equal((await send({ kind: 'Co-payment' })).status, 409);
    for (const extra of [{ payerId: 'patient' }, { funding: 'urgent' }, { funding: 's2', documentReference: 'DEMO-S2' }]) {
      const result = await send({ ...extra, kind: 'Estimate' });
      assert.equal(result.status, 200, result.data.error);
      assert.equal(result.data.billing.invoices.at(-1).payer.funding, extra.funding);
    }
    const result = await send({ funding: 'ehic', documentReference: 'DEMO-EHIC' });
    assert.equal(result.status, 200, result.data.error);
    assert.equal(result.data.billing.invoices.at(-1).payer.documentReference, 'DEMO-EHIC');
    const copay = await send({ kind: 'Co-payment' });
    assert.equal(copay.status, 200, copay.data.error);
    assert.equal(copay.data.billing.invoices.at(-1).total, 5);
    const debt = await doctor('/billing/debt/' + patientId, 'POST', {});
    assert.equal(debt.status, 200, debt.data.error);
    assert.equal(debt.data.billing.messages.at(-1).answer.debt.total, 5);
  } finally { await app.close(); }
});
