// A generic medical certificate (Tõend) with a free statement, an addressee and a valid-until date. All data is fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startEhr } from '../scripts/clinical-review/harness.mjs';

const templateId = 'forms-medical-certificate';

test('a doctor issues a medical certificate with an addressee, a future valid-until date and a replaced statement', async () => {
  const { client, close } = await startEhr();
  try {
    const doctor = client('demo-andres');
    let response = await doctor('/patients', 'POST', { name: 'Testi Lendur', personalCode: '38001010015', contact: { address: 'Proovi 2, Tallinn', phone: '+000 5551 7430', email: null, nextOfKin: null } });
    assert.equal(response.status, 200, response.data.error);
    const patientId = response.data.records.at(-1).patient.id, statement = 'Lennukõlblik alates 18.02. Saatjat ei vaja.';
    const issue = (values, who = doctor) => who('/patient-forms', 'POST', { patientId, templateId, language: 'et', text: `Tõend\n${statement}`, values });
    assert.equal((await issue({ addressee: '  ', validUntil: '2099-12-31' })).status, 400, 'blank addressee');
    assert.equal((await issue({ addressee: 'Näidislennufirma', validUntil: '2000-01-01' })).status, 400, 'date in the past');
    response = await doctor('/patient-forms', 'POST', { patientId, templateId, language: 'et', values: { addressee: 'Näidislennufirma', validUntil: '2099-12-31' } });
    assert.equal(response.status, 400, 'the [bracketed] statement was not replaced');
    assert.equal((await issue({ addressee: 'Näidislennufirma', validUntil: '2099-12-31' }, client('demo-registrar'))).status, 403, 'non-clinical role');
    response = await issue({ addressee: ' Näidislennufirma ', validUntil: '2099-12-31' });
    assert.equal(response.status, 200, response.data.error);
    const item = response.data.patientForms.at(-1);
    assert.deepEqual([item.status, item.addressee, item.validUntil], ['Issued', 'Näidislennufirma', '2099-12-31']);
    assert.deepEqual(item.paragraphs, ['Saaja: Näidislennufirma', 'Tõend', statement, 'Kehtib kuni 31.12.2099']);
  } finally { await close(); }
});
