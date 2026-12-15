// SIM14 prerequisites: the midwife role, the women's clinic units and their staff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { builtInRoles, resolveAccess } from '../ehr/permissions.js';
import { seedAdminConfig } from '../ehr/admin.js';
import { migrateCatalogue } from '../server/ehr-admin.mjs';
import { wardStructure, getWardBeds, clinics } from '../ehr/wards.js';
import { staff } from '../ehr/care-teams.js';
import { seedTemplates } from '../ehr/outpatient.js';
import { initialCoverage, consultationRoute } from '../ehr/consultation-coverage.js';
import { translate } from '../ehr/i18n.js';

const nora = 'DEMO-2062';
const ago = hours => new Date(Date.parse('2026-12-04T10:30:00+02:00') - hours * 3600000).toISOString();
const latest = (data, kind) => data.records.find(item => item.patient.id === nora).specialties.filter(item => item.kind === kind).at(-1);

test('a midwife works as a nurse without the doctors’ rights', () => {
  const midwife = builtInRoles.find(role => role.id === 'midwife');
  assert.equal(midwife.basedOn, 'nurse');
  const access = resolveAccess(['midwife'], builtInRoles);
  assert.equal(access.role, 'nurse');
  for (const right of ['recordVitals', 'administer', 'orderLab', 'register']) assert.ok(access.permissions.includes(right), right);
  for (const right of ['prescribe', 'diagnose', 'writeSummary', 'admit']) assert.ok(!access.permissions.includes(right), right);
  assert.equal(translate('et', 'Midwife'), 'Ämmaemand');
});

test('the women’s clinic has its wards, beds, clinic room and Estonian names', () => {
  const units = seedAdminConfig.orgUnits, unit = id => units.find(item => item.id === id);
  assert.deepEqual(['womens-centre', 'obstetrics', 'delivery', 'postnatal', 'neonatology', 'nicu'].map(id => [unit(id).type, unit(id).parent]),
    [['Centre', 'central'], ['Department', 'womens-centre'], ['Ward', 'obstetrics'], ['Ward', 'obstetrics'], ['Department', 'womens-centre'], ['Ward', 'neonatology']]);
  const structure = wardStructure(units);
  assert.deepEqual(structure.find(item => item.id === 'obstetrics').wards.map(ward => ward.id), ['delivery', 'postnatal']);
  assert.deepEqual(structure.find(item => item.id === 'neonatology').wards.map(ward => ward.id), ['nicu']);
  assert.deepEqual(['delivery', 'postnatal', 'nicu'].map(id => getWardBeds(id, []).length), [4, 8, 6]);
  assert.deepEqual(getWardBeds('delivery', []).map(bed => bed.number), ['1', '2', '3', '4']);
  assert.deepEqual(['Women’s clinic', 'Delivery unit', 'Postnatal ward', 'NICU', 'Neonatology'].map(text => translate('et', text)),
    ['Naistekliinik', 'Sünnitusosakond', 'Sünnitusjärgne osakond', 'Vastsündinute intensiivravi osakond', 'Neonatoloogia']);
  assert.ok(clinics.find(item => item.label === 'Obstetrics').rooms.includes('Antenatal consultation'));
  assert.deepEqual(seedTemplates.filter(item => item.room === 'Antenatal consultation').map(item => [item.userId, item.weekdays.join('')]), [['demo-epp', '12345'], ['demo-helenorg', '12345']]);
  // A structure saved before version 6 gains the women's clinic; one saved since keeps what the administrator chose.
  const older = units.filter(item => !['womens-centre', 'obstetrics', 'delivery', 'postnatal', 'clinic-obstetrics', 'neonatology', 'nicu'].includes(item.id));
  assert.deepEqual(migrateCatalogue('orgUnits', older, 5).length, units.length);
  assert.equal(migrateCatalogue('orgUnits', older, 6).length, older.length);
});

test('obstetric and neonatal requests go to their consultation teams', () => {
  const route = targetId => consultationRoute({ patientId: nora, encounterId: 'current', targetType: 'specialty', targetId, priority: 'Urgent', origin: { wardId: 'delivery', unitId: 'obstetrics' } }, initialCoverage, staff, '2026-12-04T08:30:00Z');
  assert.deepEqual([route('obstetrics').teamId, route('obstetrics').recipientIds], ['OBS-CONSULT', ['demo-helenorg']]);
  assert.deepEqual([route('neonatology').teamId, route('neonatology').recipientIds], ['NEO-CONSULT', ['demo-marko']]);
});

test('the new staff sign in; a midwife keeps labour and birth records but cannot prescribe', async () => {
  const app = await fixture();
  try {
    for (const id of ['demo-helenorg', 'demo-marko', 'demo-epp', 'demo-tiina', 'demo-kertu']) {
      const { data } = await (await app.as(id))('/workspace');
      assert.equal(data.currentUser.id, id);
    }
    const midwife = await app.as('demo-maret');
    let { data } = await midwife('/workspace');
    assert.deepEqual([data.currentUser.role, data.currentUser.roles, data.currentUser.wardId], ['nurse', ['midwife'], 'delivery']);
    assert.ok(data.demoUsers.some(person => person.id === 'demo-epp' && person.roles.includes('midwife')), 'Midwives appear in the staff directory');
    assert.equal((await midwife('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'labour', values: { onset: 'Spontaneous', start: ago(8) } })).status, 403, 'Outside her ward, a chart needs a reason');
    await midwife(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    ({ data } = await midwife('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'labour', values: { onset: 'Spontaneous', start: ago(8) } }));
    const labour = latest(data, 'labour');
    ({ data } = await midwife(`/specialties/${labour.id}/entry`, 'POST', { expectedVersion: 1, entry: { time: ago(6), dilatation: 4, fetalHeart: 140 } }));
    assert.equal(latest(data, 'labour').entries.length, 1);
    assert.equal((await midwife(`/specialties/${labour.id}/entry`, 'POST', { expectedVersion: 2, entry: { time: ago(5), dilatation: 'many', fetalHeart: 140 } })).status, 400, 'Invalid partogram entry');
    const birth = { birthTime: ago(2), fullDilatation: ago(2.5), placentaTime: ago(1.8), mode: 'Spontaneous vaginal', bloodLossMl: 300, perineum: 'Intact', babySex: 'Female', weightG: 3200, lengthCm: 50, headCm: 34, apgar1: 8, apgar5: 9 };
    ({ data } = await midwife('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'birth', values: birth }));
    ({ data } = await midwife(`/specialties/${latest(data, 'birth').id}/sign`, 'POST', { expectedVersion: 1 }));
    assert.deepEqual([latest(data, 'birth').status, latest(data, 'birth').signedBy], ['Signed', 'Maret Lill']);
    const prescription = await midwife('/medications', 'POST', { patientId: nora, drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours', indication: 'Pain' });
    assert.equal(prescription.status, 403);
  } finally { await app.close(); }
});

test('SIM14 0A1: a midwife opens the antenatal visit she holds; others still need a doctor', async () => {
  const { openEncounter } = await import('../ehr/adt.js');
  const record = { patient: { id: 'P1' }, encounters: [] }, time = '2026-12-04T10:00:00+02:00';
  const input = { type: 'Outpatient', clinic: 'Obstetrics', room: 'Antenatal consultation', reason: 'Antenatal visit', responsibleUserId: 'demo-epp' };
  const appointment = { patientId: 'P1', userId: 'demo-epp', clinic: 'Obstetrics', room: 'Antenatal consultation' };
  assert.equal(openEncounter(record, input, { id: 'E1', time, records: [], appointment }).encounter.responsibleUserId, 'demo-epp');
  assert.throws(() => openEncounter(record, input, { id: 'E1', time, records: [] }), /doctor or resident/, 'not without her booking');
  assert.throws(() => openEncounter(record, input, { id: 'E1', time, records: [], appointment: { ...appointment, userId: 'demo-helenorg' } }), /doctor or resident/, 'not on another clinician’s booking');
  assert.throws(() => openEncounter(record, { ...input, responsibleUserId: 'demo-jaana' }, { id: 'E1', time, records: [], appointment: { ...appointment, userId: 'demo-jaana' } }), /doctor or resident/, 'a nurse who is not a midwife');
});
