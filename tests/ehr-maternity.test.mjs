import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { builtInRoles, resolveAccess } from '../ehr/permissions.js';
import { openEncounter } from '../ehr/adt.js';
import { initialCoverage, consultationRoute } from '../ehr/consultation-coverage.js';
import { staff } from '../ehr/care-teams.js';

const nora = 'DEMO-2062';
const ago = hours => new Date(Date.parse('2026-12-04T10:30:00+02:00') - hours * 3600000).toISOString();
const latest = (data, kind) => data.records.find(item => item.patient.id === nora).specialties.filter(item => item.kind === kind).at(-1);

test('a midwife has nursing rights, opens only the antenatal visit she holds, and obstetric requests reach their teams', () => {
  const access = resolveAccess(['midwife'], builtInRoles);
  assert.equal(access.role, 'nurse');
  for (const right of ['recordVitals', 'administer', 'orderLab', 'register']) assert.ok(access.permissions.includes(right), right);
  for (const right of ['prescribe', 'diagnose', 'writeSummary', 'admit']) assert.ok(!access.permissions.includes(right), right);
  const record = { patient: { id: 'P1' }, encounters: [] }, time = '2026-12-04T10:00:00+02:00';
  const input = { type: 'Outpatient', clinic: 'Obstetrics', room: 'Antenatal consultation', reason: 'Antenatal visit', responsibleUserId: 'demo-epp' };
  const appointment = { patientId: 'P1', userId: 'demo-epp', clinic: 'Obstetrics', room: 'Antenatal consultation' };
  assert.equal(openEncounter(record, input, { id: 'E1', time, records: [], appointment }).encounter.responsibleUserId, 'demo-epp');
  assert.throws(() => openEncounter(record, input, { id: 'E1', time, records: [], appointment: { ...appointment, userId: 'demo-helenorg' } }), /doctor or resident/, 'not on another clinician’s booking');
  assert.throws(() => openEncounter(record, { ...input, responsibleUserId: 'demo-jaana' }, { id: 'E1', time, records: [], appointment: { ...appointment, userId: 'demo-jaana' } }), /doctor or resident/, 'not a nurse who is not a midwife');
  const route = targetId => consultationRoute({ patientId: nora, encounterId: 'current', targetType: 'specialty', targetId, priority: 'Urgent', origin: { wardId: 'delivery', unitId: 'obstetrics' } }, initialCoverage, staff, '2026-12-04T08:30:00Z');
  assert.deepEqual([route('obstetrics').teamId, route('obstetrics').recipientIds], ['OBS-CONSULT', ['demo-helenorg']]);
  assert.deepEqual([route('neonatology').teamId, route('neonatology').recipientIds], ['NEO-CONSULT', ['demo-marko']]);
});

test('a midwife records labour and signs a birth but cannot prescribe', async () => {
  const app = await fixture();
  try {
    const midwife = await app.as('demo-maret');
    const labour = { patientId: nora, encounterId: 'current', kind: 'labour', values: { onset: 'Spontaneous', start: ago(8) } };
    assert.equal((await midwife('/specialties', 'POST', labour)).status, 403, 'outside her ward, a chart needs a reason');
    await midwife(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    let { data } = await midwife('/specialties', 'POST', labour);
    ({ data } = await midwife(`/specialties/${latest(data, 'labour').id}/entry`, 'POST', { expectedVersion: 1, entry: { time: ago(6), dilatation: 4, fetalHeart: 140 } }));
    assert.equal(latest(data, 'labour').entries.length, 1);
    const birth = { birthTime: ago(2), fullDilatation: ago(2.5), placentaTime: ago(1.8), mode: 'Spontaneous vaginal', bloodLossMl: 300, perineum: 'Intact', babySex: 'Female', weightG: 3200, lengthCm: 50, headCm: 34, apgar1: 8, apgar5: 9 };
    ({ data } = await midwife('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'birth', values: birth }));
    ({ data } = await midwife(`/specialties/${latest(data, 'birth').id}/sign`, 'POST', { expectedVersion: 1 }));
    assert.deepEqual([latest(data, 'birth').status, latest(data, 'birth').signedBy], ['Signed', 'Maret Lill']);
    assert.equal((await midwife('/medications', 'POST', { patientId: nora, drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours', indication: 'Pain' })).status, 403);
  } finally { await app.close(); }
});
