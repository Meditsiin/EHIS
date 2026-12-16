import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { searchAddresses } from '../server/ehr-addresses.mjs';
import { scopePatientValues } from '../ehr/data-access.js';

const address = 'Näidise tn 12-4, 10115 Tallinn';
const example = { id: 'DEMO-NAI-12-4', country: 'EE', county: 'Harju maakond', municipality: 'Tallinn', settlement: 'Tallinn', street: 'Näidise tn', building: '12', apartment: '4', postcode: '10115' };
test('address search resolves house and apartment numbers, supports diacritics and pages all matches', () => {
  for (const query of ['naidise 12-4', '10115 12 4', 'TALLINN 12-4', address]) {
    assert.deepEqual(searchAddresses(query), { total: 1, rows: [{ address, ...example }] });
  }
  assert.equal(searchAddresses('Parnu 7-15').rows[0].postcode, '80010');
  assert.equal(searchAddresses('Proovi tee 3').rows[0].apartment, null);
  assert.equal(searchAddresses('Näidise 12-99').total, 0);
  const { rows, total } = searchAddresses('tallinn');
  assert.ok(total > rows.length);
  const matches = Array.from({ length: Math.ceil(total / rows.length) }, (_, page) => searchAddresses('tallinn', page).rows).flat();
  assert.equal(new Set(matches.map(row => row.id)).size, total);
  assert.ok(matches.some(row => row.address === address));
});

test('the address policy also protects the reference and components in chart and revision responses', () => {
  const contact = { address, addressDetails: example, phone: '+000 5550 0999' };
  const visible = scopePatientValues({ patient: { contact }, history: [{ entityType: 'contact', before: contact, after: contact }] }, { fieldAccess: { 'contact.address': 'none' } });
  for (const row of [visible.patient.contact, visible.history[0].before, visible.history[0].after]) assert.deepEqual(row, { phone: contact.phone });
});

test('authorized address lookup returns only catalogue rows and registration also accepts arbitrary text', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as(), registrar = await app.as('demo-registrar'), student = await app.as('demo-kai');
    const find = (request, body) => request('/addresses/search', 'POST', body);
    assert.equal((await find(student, { query: 'Tartu' })).status, 403);
    assert.equal((await registrar('/catalogues/search', 'POST', { kind: 'systems' })).status, 403);
    assert.equal((await find(registrar, { query: 'Proovi 3' })).data.rows[0].address, 'Proovi tee 3, 50103 Tartu');
    assert.equal((await doctor('/addresses/search')).status, 405);
    for (const body of [{ query: 'ab' }, { query: 333 }, { query: 'x'.repeat(161) }, { query: 'tallinn', page: -1 }, { query: 'tallinn', patientId: 'DEMO-2048' }]) {
      assert.equal((await find(doctor, body)).status, 400);
    }
    const contact = { address, phone: null, email: null, nextOfKin: null };
    const register = await doctor('/patients', 'POST', { name: 'Address Demo', personalCode: '38001085718', contact });
    assert.equal(register.status, 200);
    const id = register.data.registeredPatientId;
    const saved = response => {
      assert.equal(response.status, 200, response.data?.error);
      return response.data.records.find(row => row.patient.id === id).patient.contact;
    };
    const update = value => doctor(`/patients/${id}/details/contact`, 'PUT', { value });
    assert.deepEqual(saved(register).addressDetails, example);
    assert.deepEqual(saved(await update({ email: 'demo@example.invalid' })).addressDetails, example);
    assert.equal((await update({ addressDetails: example })).status, 400);
    const manual = 'Fictional 77B, c/o Test & Demo';
    assert.deepEqual(saved(await update({ address: manual })), { ...contact, address: manual, email: 'demo@example.invalid' });
    assert.equal((await find(doctor, { query: manual })).data.total, 0);
    const history = (await doctor(`/patients/${id}/history`)).data.history;
    assert.equal(history[0].before.addressDetails.id, example.id);
    assert.equal(history[0].after.address, manual);
    assert.deepEqual(saved(await update({ address })).addressDetails, example);
    assert.deepEqual(saved(await update({ address: null })), { ...contact, address: null, email: 'demo@example.invalid' });
  } finally { await app.close(); }
});
