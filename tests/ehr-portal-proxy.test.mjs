// An adult's next of kin reads the chart in the portal only with recorded consent and a matching phone. All data is fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startEhr } from '../scripts/clinical-review/harness.mjs';
import { patientRecords } from '../ehr/model.js';

const maya = 'DEMO-2048', nora = 'DEMO-2062';
const ok = response => { assert.equal(response.status, 200, JSON.stringify(response.data)); return response.data; };

test('a next of kin with recorded consent reads an adult chart read-only, logged; no consent, another phone or withdrawn consent is refused', async () => {
  const { origin, client, close } = await startEhr();
  try {
    const doctor = client('demo-andres');
    let cookie;
    const daughter = async (route, body) => {
      const response = await fetch(`${origin}/api/ehr${route}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    const kin = (more, phone = '+000 5550 0301') => ({ address: null, phone: null, email: null, nextOfKin: { name: 'Nora Williams', relation: 'Daughter', phone, ...more } });
    const register = async (name, personalCode, contact) => ok(await doctor('/patients', 'POST', { name, personalCode, contact })).registeredPatientId;
    assert.equal((await doctor('/patients', 'POST', { name: 'Elsa Proovi', personalCode: '44203150128', contact: kin({ portalProxy: true }, null) })).status, 400, 'A proxy needs a phone to match');
    const withConsent = await register('Elsa Proovi', '44203150128', kin({ portalProxy: true }));
    const without = await register('Asta Proovi', '44203150237', kin({}));
    const otherPhone = await register('Helga Proovi', '44203150346', kin({ portalProxy: true }, '+000 5550 9999'));
    ok(await daughter('/portal/session', { personalCode: patientRecords.find(record => record.patient.id === nora).patient.personalCode }));
    assert.deepEqual(ok(await daughter('/portal/me')).children.map(item => [item.id, item.proxy]), [[withConsent, true]]);
    const view = ok(await daughter(`/portal/children/${withConsent}`));
    assert.ok(view.access.some(row => row.action === 'record.portal' && row.role === 'proxy' && row.userName.startsWith('Nora Williams')), 'Each proxy view is in the access log');
    for (const id of [without, otherPhone, maya]) assert.equal((await daughter(`/portal/children/${id}`)).status, 403, id);
    ok(await doctor(`/patients/${withConsent}/details/contact`, 'PUT', { value: { nextOfKin: kin({ portalProxy: false }).nextOfKin } }));
    assert.equal((await daughter(`/portal/children/${withConsent}`)).status, 403, 'Withdrawn consent ends access');
  } finally { await close(); }
});
