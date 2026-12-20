import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { installSpecialties } from '../ehr/specialties-view.js';
import { patientRecords } from '../ehr/model.js';
import { checkFluid, dietState, fluidBalance, nilByMouth } from '../ehr/nursing.js';

test('nutrition dialogs stay on the selected patient and cannot send a ward list', () => {
  const previousDocument = globalThis.document;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  try {
    const home = (id, service) => ({ id, kind: 'homeNutrition', status: 'Active', values: { service, responsibleId: 'doctor', nextContact: '2026-12-10' } });
    const records = patientRecords.slice(0, 2).map(record => structuredClone(record));
    records[0].specialties = [home('HOME-MAYA', 'Selected home service')];
    records[1].specialties = [home('HOME-LEO', 'Other patient home service'), { kind: 'dietOrder', status: 'Active', values: { from: '2026-12-01', restrictions: [], meals: ['lunch'], note: 'Other patient kitchen note' } }];
    let selected = records[0], body = '', title = '', saves = 0;
    const clicks = [], changes = [], surface = { addEventListener(type, handler) { if (type === 'click') clicks.push(handler); if (type === 'change') changes.push(handler); } };
    installSpecialties({
      state: { role: 'clinician', currentUser: { id: 'doctor', role: 'doctor' } }, root: surface, dialog: surface,
      record: () => selected, records: () => records, patientIdentity: patient => patient.name, date: value => value,
      openDialog: (heading, html) => { title = heading; body = html; }, saveChange: () => { saves++; },
    });
    const click = attribute => clicks[0]({ target: { closest: selectors => selectors.includes(`[${attribute}]`) ? { dataset: {}, hasAttribute: name => name === attribute } : null } });
    click('data-spc-kitchen');
    assert.equal(title, 'Patient meal orders');
    assert.match(body, /Maya Bennett/);
    assert.doesNotMatch(body, /Leo Anders|Other patient kitchen note|spc-k-group|spc-kitchen-send/);
    click('data-spc-home');
    assert.equal(title, 'Home nutrition services');
    assert.match(body, /Selected home service|HOME-MAYA/);
    assert.doesNotMatch(body, /Leo Anders|Other patient home service|HOME-LEO/);
    selected = { ...selected, specialties: [] };
    click('data-spc-home');
    assert.match(body, /No home nutrition services for this patient/);
    assert.doesNotMatch(body, /HOME-LEO/);
    selected = { ...selected, patient: { ...selected.patient, location: { setting: 'Outpatient' } } };
    click('data-spc-kitchen');
    assert.match(body, /No meal order for this patient on the selected date and meal/);
    const prior = body;
    click('data-spc-kitchen-send');
    changes[0]({ target: { id: 'spc-k-group' } });
    assert.equal(saves, 0, 'Removed ward actions cannot be invoked through a stale DOM control');
    assert.equal(body, prior);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

const maya = 'DEMO-2048';
const at = (day, clock) => new Date(`2026-12-0${day}T${clock}:00+02:00`).toISOString();
const recordOf = (data, id) => data.records.find(item => item.patient.id === id);

test('the newer of nil by mouth and the diet order applies; a meal is charted by the share eaten outside the fluid balance', () => {
  const order = (values, createdAt) => ({ id: 'SPC-T', kind: 'dietOrder', status: 'Active', createdAt, values: { restrictions: [], menuId: null, meals: ['breakfast', 'lunch', 'dinner'], supplementId: null, from: '2026-12-01', note: null, ...values } });
  const diet = (value, recordedAt) => ({ kind: 'diet', patientId: patientRecords[0].patient.id, diet: value, from: recordedAt, recordedAt, status: 'Recorded' });
  const withOrder = (values, createdAt = at(4, '11:00')) => ({ ...patientRecords[0], specialties: [order(values, createdAt)] });
  assert.equal(nilByMouth(withOrder({ textureLevel: '5', drinkLevel: '2' }), [diet('Nil by mouth', at(4, '09:00'))]), false, 'a later IDDSI order ends nil by mouth');
  assert.equal(dietState(withOrder({ textureLevel: '5' }), [diet('Nil by mouth', at(4, '11:30'))], at(4, '12:00')).nilByMouth, true, 'a later nil by mouth overrides the order');
  assert.equal(dietState(withOrder({ textureLevel: '5', from: '2026-12-05' }), [diet('Nil by mouth', at(4, '09:00'))], at(4, '12:00')).nilByMouth, true, 'an order from tomorrow does not end it today');
  assert.equal(nilByMouth(withOrder({ restrictions: ['nbm'] }, at(4, '08:00')), [diet('Soft diet', at(4, '10:00'))]), false, 'a later diet instruction ends a nil-by-mouth order');

  const fluid = input => checkFluid({ direction: 'in', time: at(4, '08:30'), ...input }, at(4, '09:00'));
  const meal = fluid({ route: 'Meal', eatenPercent: 50, texture: '5' });
  assert.deepEqual([meal.volume, meal.eatenPercent, meal.texture], [0, 50, '5']);
  assert.throws(() => fluid({ route: 'Meal', eatenPercent: 40 }), /meal was eaten/);
  assert.throws(() => fluid({ route: 'Meal', eatenPercent: 50, texture: ['5'] }), /texture/, 'only a listed IDDSI level');
  const record = { ...patientRecords[0], medications: [], doseRecords: [], specialties: [] };
  const entries = [{ kind: 'fluid', patientId: record.patient.id, ...meal, status: 'Recorded' }, { kind: 'fluid', patientId: record.patient.id, direction: 'in', route: 'Oral', volume: 200, time: at(4, '08:40'), status: 'Recorded' }];
  const balance = fluidBalance(record, entries, at(4, '07:00'), at(4, '10:00'));
  assert.deepEqual([balance.intake, balance.byRoute.Meal], [200, undefined]);
});

test('API: a scheduled nil by mouth keeps the current instruction until then, its stop survives an error, and who charts meals', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), assistant = await app.as('demo-hooldaja'), physio = await app.as('demo-katrin');
    const diet = (id, body) => nurse(`/nursing/patients/${id}/diet`, 'POST', body);
    const state = data => dietState(recordOf(data, maya), data.nursing.entries, data.now);
    const kitchenOrder = data => recordOf(data, maya).specialties.find(item => item.id === 'SPC-MAYA-DIET');
    const midnight = at(5, '00:00'), npo = (from, stopReason) => ({ diet: 'Nil by mouth', from, note: 'Fasting', stopReason });
    assert.equal((await diet(maya, { diet: 'Fluids only', from: at(4, '10:00') })).status, 200);
    // A nil by mouth from midnight schedules the kitchen stop; fluids only still applies until then.
    let response = await diet(maya, npo(midnight, 'Theatre tomorrow'));
    assert.equal(response.status, 200, response.data.error);
    const first = response.data.nursing.entries.at(-1);
    assert.equal(kitchenOrder(response.data).stopsAt, midnight);
    assert.deepEqual([state(response.data).instruction?.diet, state(response.data).orderNewer, state(response.data).upcoming?.diet], ['Fluids only', false, 'Nil by mouth']);
    // A sooner nil by mouth entered in error restores the scheduled stop.
    response = await diet(maya, npo(at(4, '10:15'), 'Vomiting'));
    const second = response.data.nursing.entries.at(-1);
    assert.deepEqual([kitchenOrder(response.data).status, kitchenOrder(response.data).stoppedByNursingId], ['Stopped', second.id]);
    response = await nurse(`/nursing/entries/${second.id}/error`, 'POST', {});
    assert.equal(response.status, 200, response.data.error);
    const restored = kitchenOrder(response.data);
    assert.deepEqual([restored.status, restored.stopsAt, restored.stoppedByNursingId], ['Active', midnight, first.id]);

    // The care assistant charts a meal; a physiotherapist does not.
    const meal = extra => ({ direction: 'in', route: 'Meal', eatenPercent: 25, texture: '5', time: at(4, '10:20'), ...extra });
    response = await assistant(`/nursing/patients/${maya}/fluids`, 'POST', meal({ note: 'Dinner' }));
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual([response.data.nursing.entries.at(-1).eatenPercent, response.data.nursing.entries.at(-1).by], [25, 'Malle Jõe']);
    assert.equal((await assistant(`/nursing/patients/${maya}/fluids`, 'POST', meal({ eatenPercent: 33 }))).status, 400);
    assert.equal((await physio(`/nursing/patients/${maya}/fluids`, 'POST', meal())).status, 403);
  } finally { await app.close(); }
});
