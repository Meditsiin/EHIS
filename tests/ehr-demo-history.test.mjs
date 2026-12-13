import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords, demoNow, tests, importCandidates, importSources, formulary, doseAllowed, doseSchedule, isInfusion, infusionState } from '../ehr/model.js';
import { register } from '../ehr/medication-chart.js';
import { getStaffItems } from '../ehr/staff.js';

const maya = patientRecords.find(record => record.patient.id === 'DEMO-2048');

test('Maya has daily care throughout one ongoing hospitalization from 9 November', () => {
  const current = maya.encounters.find(encounter => encounter.id === 'current');
  assert.equal(current.status, 'Active');
  assert.equal(current.start, '2026-11-09T08:00:00+02:00');
  assert.equal(maya.patient.admission, current.start, 'The patient header and encounter use the same admission date');
  assert.ok(Date.parse(demoNow) - Date.parse(current.start) >= 21 * 86400000);
  assert.ok(!maya.encounters.some(encounter => encounter.id.includes('november')), 'November care belongs to the current stay');
  for (let at = Date.parse(current.start); at <= Date.parse(demoNow); at += 86400000) {
    const date = new Date(at).toISOString().slice(0, 10);
    assert.ok(maya.observations.some(item => item.encounterId === 'current' && item.time.startsWith(date)), `${date}: serial laboratory results`);
    assert.ok(maya.vitals.some(item => (item.encounterId || 'current') === 'current' && item.time.startsWith(date)), `${date}: nursing observations`);
  }
  for (const item of [...maya.observations, ...maya.notes, ...maya.imaging, ...maya.vitals].filter(item => item.time >= '2026-11-09')) assert.equal(item.encounterId || 'current', 'current', item.id);
  assert.ok(!maya.events.some(event => event.encounterId === 'current' && event.type === 'encounter' && /discharg/i.test(event.label)));
  assert.equal(maya.events.find(event => event.id === 'event-admission').time, current.start);
  const alt = maya.observations.filter(item => item.testId === 'alt').toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const at = date => alt.find(item => item.time.startsWith(date)).value;
  assert.ok(at('2026-11-09') > at('2026-11-16'), 'Initial results improve');
  assert.ok(at('2026-11-18') > at('2026-11-16'), 'Cholangitis on 17 November raises ALT again');
  assert.ok(at('2026-11-30') > at('2026-11-24'), 'Later results show recurrence');
  assert.ok(at('2026-12-02') > at('2026-11-30'), 'The December flare prompts a repeat work-up');
});

test('Maya history has unique identities, valid encounter links and no future care entries', () => {
  const encounters = new Map(maya.encounters.map(item => [item.id, item]));
  for (const rows of [maya.encounters, maya.observations, maya.notes, maya.events, maya.imaging, maya.medications, maya.vitals]) {
    assert.equal(new Set(rows.map(item => item.id)).size, rows.length);
  }
  for (const item of [...maya.observations, ...maya.notes, ...maya.imaging, ...maya.vitals]) {
    assert.ok(Date.parse(item.time) <= Date.parse(demoNow), item.id);
    if (!item.encounterId) continue;
    const encounter = encounters.get(item.encounterId);
    assert.ok(encounter, item.id);
    assert.ok(Date.parse(item.time) >= Date.parse(encounter.start), item.id);
    assert.ok(Date.parse(item.time) <= Date.parse(encounter.end), item.id);
  }
  for (const item of maya.observations) {
    assert.ok(tests[item.testId], item.id);
    assert.ok(Number.isFinite(item.value), item.id);
  }
  for (const event of maya.events) {
    assert.ok(encounters.has(event.encounterId), event.id);
    for (const [field, rows] of [['noteId', maya.notes], ['reportId', maya.imaging], ['medicationId', maya.medications]]) {
      if (event[field]) assert.ok(rows.some(item => item.id === event[field] && (item.encounterId || 'current') === event.encounterId), event.id);
    }
    for (const id of event.observationIds || []) {
      assert.ok(maya.observations.some(item => item.id === id && item.encounterId === event.encounterId), id);
    }
  }
});

test('historical results and imaging appear once, released, in the staff worklists', () => {
  const labs = getStaffItems({ role: 'laboratory', records: [maya] });
  for (const event of maya.events.filter(item => item.id.startsWith('event-maya-labs-'))) {
    const matches = labs.filter(item => item.sourceEventId === event.id);
    assert.equal(matches.length, 1, event.id);
    assert.equal(matches[0].status, 'Released');
    assert.equal(matches[0].results.length, event.observationIds.length);
    if (event.testIds.includes('inr')) assert.match(matches[0].specimen, /citrate/);
    if (event.testIds.includes('hb')) assert.match(matches[0].specimen, /EDTA/);
  }
  const imaging = getStaffItems({ role: 'radiology', records: [maya] });
  for (const report of maya.imaging.filter(item => item.id.startsWith('image-maya-nov-'))) {
    const matches = imaging.filter(item => item.report?.id === report.id);
    assert.equal(matches.length, 1, report.id);
    assert.equal(matches[0].status, 'Released');
  }
});

test('completed early-stay prescriptions remain in the current case without becoming a separate import source', () => {
  const early = maya.medications.filter(item => item.id.startsWith('nov-'));
  assert.equal(early.length, 3);
  for (const medication of early) {
    assert.equal(medication.encounterId, 'current');
    assert.equal(medication.status, 'Completed');
    assert.ok(Date.parse(medication.start) >= Date.parse(maya.patient.admission));
  }
  assert.deepEqual(importSources(maya, 'hospital').map(item => item.id), ['home', 'previous']);
  assert.ok(!importCandidates(maya, 'current', 'home').some(candidate => candidate.id.startsWith('nov-')), 'Completed courses are excluded from the current home-medication import');
});

test('Maya spends 17–21 November in intensive care with medicines by every route', () => {
  const events = maya.events.filter(event => event.type === 'encounter' && event.time.startsWith('2026-11-'));
  assert.deepEqual(events.filter(event => /Transferred/.test(event.label)).map(event => event.label), ['Transferred to ICU', 'Transferred to Ward 4B']);
  const icu = maya.medications.filter(item => item.id.startsWith('icu-'));
  for (const item of icu) {
    const product = formulary.find(drug => drug.id === item.drugId)?.products.find(entry => entry.route === item.route);
    assert.ok(product, `${item.id}: a formulary product for its route`);
    assert.ok(doseAllowed(product, item.dose) && product.frequencies.includes(item.frequency), `${item.id}: listed dose and frequency`);
    assert.ok(register[item.drugId].gtin[item.route], `${item.id}: a package to scan`);
    assert.equal(item.status, 'Completed');
    assert.ok(item.start >= '2026-11-17T21' && item.end > item.start, item.id);
  }
  const routes = new Set(icu.map(item => item.route));
  for (const route of ['IV', 'Subcutaneous', 'Nasogastric']) assert.ok(routes.has(route), route);
  assert.ok(icu.some(item => item.drugId === 'noradrenaline' && isInfusion(item)), 'Vasopressor infusion');
  assert.ok(icu.some(item => item.drugId === 'enteral-feed' && isInfusion(item)), 'Nasogastric feed');
  assert.ok(icu.some(item => item.route === 'Nasogastric' && /tablet/i.test(item.form)), 'Tablets via the tube');
  // Home medicines are held in intensive care, not shown as given by mouth.
  const doses = doseSchedule(maya, '2026-11-18', 1);
  assert.equal(doses.find(row => row.medication.id === 'med-amlodipine').doses[0].status, 'Held');
  assert.ok(doses.find(row => row.medication.id === 'icu-meropenem').doses.every(dose => dose.status === 'Given'));
  assert.ok(maya.vitals.filter(item => item.id.startsWith('vitals-maya-icu-')).length >= 40, 'Two-hourly intensive care observations');
  // Pump entries: the noradrenaline syringes never run dry and the infusion ends when the prescription does.
  const nor = icu.find(item => item.id === 'icu-noradrenaline'), run = infusionState(maya, nor, nor.start, nor.end);
  assert.equal(run.running, false);
  assert.ok(run.volume > 50 && run.events.filter(event => event.action === 'bag').length === 3);
  const changes = run.events.filter(event => ['started', 'bag', 'stopped'].includes(event.action)).map(event => event.time);
  for (let i = 1; i < changes.length; i++) assert.ok(infusionState(maya, nor, changes[i - 1], changes[i]).volume <= 50, `Syringe ${i} holds 50 mL`);
});
