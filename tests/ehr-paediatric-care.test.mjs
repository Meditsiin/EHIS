// Paediatric care: weight-based children's analgesia, the safeguarding check, a parent consenting and taking care leave
// for a child, and the parent's portal view and messages for the child. All data is fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startEhr } from '../scripts/clinical-review/harness.mjs';
import { draftPrescription, patientRecords } from '../ehr/model.js';
import { seedAdminConfig, fieldShown } from '../ehr/admin.js';

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const childCode = '61705114229', motherCode = '48803150223', phone = '+000 5551 7420';
const contact = { address: 'Proovi 1, Tallinn', phone, email: null, nextOfKin: { name: 'Kerli Sepp', relation: 'Parent', phone } };
const recordOf = (data, id) => data.records.find(item => item.patient.id === id);
const codeOf = id => patientRecords.find(record => record.patient.id === id).patient.personalCode;

test('children’s ibuprofen and paracetamol are limited by weight and given as a suspension; safeguarding is asked for children only', () => {
  const base = patientRecords.find(record => record.patient.id === 'DEMO-2048');
  const patient = (weightKg, age = 9) => ({ ...base, patient: { ...base.patient, age, weightKg, allergies: [], allergyDetails: [] }, medications: [], homeMedications: [] });
  const order = (drugId, dose, frequency, record) => draftPrescription({ drugId, dose, route: 'Oral', frequency, indication: 'Pain' }, record);
  const ibuprofen = order('ibuprofen', '300 mg', 'Every 8 hours', patient(30));
  assert.deepEqual([ibuprofen.maxDailyMg, ibuprofen.form], [900, 'Oral suspension 20 mg/mL']);
  assert.throws(() => order('ibuprofen', '400 mg', 'Every 8 hours', patient(30)), /900 mg limit for 30 kg/);
  assert.throws(() => order('ibuprofen', '300 mg', 'Every 8 hours', patient(undefined)), /Record a weight/);
  assert.equal(order('paracetamol', '450 mg', 'Every 6 hours', patient(30)).form, 'Oral suspension 24 mg/mL');
  assert.deepEqual([order('ibuprofen', '400 mg', 'Every 8 hours', patient(80, 58)).form, order('ibuprofen', '800 mg', 'Every 8 hours', patient(80, 58)).maxDailyMg], ['Tablet', 2400]);
  const safeguarding = seedAdminConfig.fields.find(item => item.id === 'fld-safeguarding');
  assert.ok(fieldShown(safeguarding, { age: 9 }) && !fieldShown(safeguarding, { age: 18 }));
});

test('a parent consents and takes care leave for a child, sees issued certificates and messages the care team in the portal', async () => {
  const { origin, client, close } = await startEhr();
  const portal = async personalCode => {
    let cookie;
    const request = async (route, body) => {
      const response = await fetch(`${origin}/api/ehr${route}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    assert.equal((await request('/portal/session', { personalCode })).status, 200);
    return request;
  };
  try {
    const doctor = client('demo-andres'), nurse = client('demo-jaana');
    let response = await doctor('/patients', 'POST', { name: 'Kerli Sepp', personalCode: motherCode, contact: { ...contact, nextOfKin: { name: 'Tarmo Sepp', relation: 'Spouse', phone: '+000 5551 7421' } } });
    assert.equal(response.status, 200, response.data.error);
    const motherId = response.data.records.at(-1).patient.id;
    response = await doctor('/patients', 'POST', { name: 'Mirtel Sepp', personalCode: childCode, contact });
    const id = response.data.records.at(-1).patient.id;
    response = await doctor(`/patients/${id}/encounters`, 'POST', { type: 'Inpatient', ward: 'Paediatric ward', bed: '2', reason: 'Head injury observation', responsibleUserId: 'demo-andres' });
    assert.equal(response.status, 200, response.data.error);
    const encounterId = recordOf(response.data, id).encounters.find(item => item.status === 'Active').id;

    // A child does not sign alone: the consent names the parent's relation.
    const consent = response.data.orderConfig.forms.find(form => form.label === 'General consent to a procedure');
    const sign = extra => doctor('/patient-forms', 'POST', { patientId: id, templateId: consent.id, signer: 'Kerli Sepp', signature: pixel, ...extra });
    assert.equal((await sign({})).status, 400);
    response = await sign({ relation: 'Parent' });
    assert.equal(response.status, 200, response.data.error);
    assert.match(response.data.patientForms.find(form => form.patientId === id).paragraphs[0], /on behalf of Mirtel Sepp \(61705114229\)/);
    response = await doctor('/patient-forms', 'POST', { patientId: id, templateId: 'forms-school-certificate', language: 'et' });
    assert.equal(response.status, 200, response.data.error);
    const issued = response.data.patientForms.at(-1);

    // Care leave names a caregiver other than the patient; only a doctor issues it.
    const leave = { patientId: id, encounterId, type: 'Care leave', start: '2026-12-04', diagnosisCode: 'S52.5' }, caregiver = { name: 'Kerli Sepp', personalCode: motherCode };
    assert.equal((await doctor('/work-certificates', 'POST', leave)).status, 400);
    assert.equal((await doctor('/work-certificates', 'POST', { ...leave, caregiver: { ...caregiver, personalCode: childCode } })).status, 400);
    assert.equal((await nurse('/work-certificates', 'POST', { ...leave, caregiver })).status, 403);
    response = await doctor('/work-certificates', 'POST', { ...leave, caregiver });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(recordOf(response.data, id).workCertificates.at(-1).caregiver, caregiver);

    // The portal shows the parent the issued certificate, not the signed consent, in the child's view only.
    const parent = await portal(motherCode), unrelated = await portal(codeOf('DEMO-2048'));
    const child = await parent(`/portal/children/${id}`);
    assert.equal(child.status, 200, child.data.error);
    assert.deepEqual(child.data.forms.map(form => form.id), [issued.id]);
    assert.deepEqual((await parent('/portal/me')).data.forms, []);

    // The parent messages the child's care team; the message is audited under the parent and a reply reaches them.
    const route = `/portal/children/${id}/messages`;
    assert.equal((await parent(route, { text: 'Hi', toId: 'demo-nobody' })).status, 400, 'Not in the care team');
    response = await parent(route, { text: 'Mirtel has a rash since yesterday.' });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.messages.map(item => [item.from, item.patientId]), [['patient', id]]);
    assert.deepEqual((await parent('/portal/me')).data.messages, [], 'The parent’s own thread is separate');
    assert.equal((await doctor('/portal-messages', 'POST', { patientId: id, text: 'Please send a photo.' })).status, 200);
    const audit = (await doctor(`/admin/audit?patient=${id}`)).data.entries.find(entry => entry.action === 'portalMessage.sent' && entry.after?.from === 'patient');
    assert.equal(audit?.userId, `portal:${motherId}`);
    assert.equal((await unrelated(`/portal/children/${id}`)).status, 403);
    assert.equal((await unrelated(route, { text: 'Not my child' })).status, 403);
    assert.deepEqual((await parent(`/portal/children/${id}`)).data.messages.map(item => item.text), ['Mirtel has a rash since yesterday.', 'Please send a photo.'], 'Refused sends wrote nothing');
  } finally { await close(); }
});
