// What the portal shows of a planned discharge and of home medicines held in hospital, and the printed letter's
// recipient in the access log. All data is fictional.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getDemoNow, patientRecords } from '../ehr/model.js';

const maya = 'DEMO-2048';

test('API: the portal shows the planned discharge and held home medicines without staff reasons; a print logs its addressee', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const plannedDischarge = new Date(Date.parse(getDemoNow()) + 2 * 86400000).toISOString();
    assert.equal((await doctor(`/patients/${maya}/bed-plan`, 'PUT', { encounterId: 'current', profile: null, plannedDischarge, destination: 'Care home', receiving: 'Kaasiku Hooldekodu' })).status, 200);
    assert.equal((await doctor('/medications/med-amlodipine/pause', 'POST', { reason: 'Low blood pressure' })).status, 200);
    assert.equal((await doctor(`/patients/${maya}/disclosure`, 'POST', { action: 'printed', recipient: 42 })).status, 400);
    assert.equal((await doctor(`/patients/${maya}/disclosure`, 'POST', { action: 'printed', recipient: 'Kaasiku Hooldekodu' })).status, 200);
    const portal = await app.as('demo-andres');
    assert.equal((await portal('/portal/session', 'POST', { personalCode: patientRecords.find(item => item.patient.id === maya).patient.personalCode })).status, 200);
    const view = (await portal('/portal/me')).data;
    const hold = Object.fromEntries(view.homeMedications.map(item => [item.name, item.hold]));
    assert.deepEqual([hold.Amlodipine, hold.Ibuprofen, hold.Omeprazole], ['Paused', 'Stopped in hospital', null]);
    assert.ok(!JSON.stringify(view.homeMedications).includes('Low blood pressure'), 'the pause reason stays in the chart');
    const stay = view.encounters.find(item => item.id === 'current');
    assert.deepEqual([stay.plannedDischarge, stay.destination, stay.receiving], [plannedDischarge, 'Care home', 'Kaasiku Hooldekodu']);
    assert.deepEqual(view.access.filter(row => row.action === 'record.printed').map(row => row.recipient), ['Kaasiku Hooldekodu']);
  } finally { await app.close(); }
});
