import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { rowPoints, flowsheetWindow } from '../ehr/nursing.js';
import { flowsheetPanel } from '../ehr/flowsheet-view.js';
import { draftVitals, hasVitalSigns } from '../ehr/model.js';
import { checkEntry, ctgRecord } from '../ehr/specialties.js';

const maya = 'DEMO-2048', nora = 'DEMO-2062';
const ago = hours => new Date(Date.parse('2026-12-04T10:30:00+02:00') - hours * 3600000).toISOString();
const latest = (data, id, kind) => data.records.find(item => item.patient.id === id).specialties.filter(item => item.kind === kind).at(-1);

test('pregnancy and labour entries reach the flowsheet read-only: blood pressure, fetal heart rate and the CTG category', () => {
  const pregnancy = { kind: 'pregnancy', status: 'Active', entries: [
    { time: ago(3), systolic: 158, diastolic: 104, weightKg: 82.5, fetalHeart: 142 },
    { time: ago(1), systolic: 160, diastolic: 106, fetalHeart: 150, ctgVariability: '<5 bpm', ctgDecelerations: 'Late', ctgCategory: 'Pathological' },
  ] };
  const labour = { kind: 'labour', status: 'Entered in error', entries: [{ time: ago(2), systolic: 190, pulse: 120 }] };
  const record = { patient: { id: nora }, vitals: [], specialties: [pregnancy, labour] };
  const from = ago(6), to = ago(0);
  const bp = rowPoints('bp', { record }, from, to);
  assert.deepEqual(bp.map(p => p.text), ['158/104', '160/106'], 'an entered-in-error record is left out');
  assert.ok(bp.every(p => p.source === 'Pregnancy record' && !p.vitalsId), 'read-only, sourced from the pregnancy record');
  assert.deepEqual(rowPoints('weight', { record }, from, to).map(p => p.value), [82.5]);
  assert.deepEqual(rowPoints('fetalHeart', { record }, from, to).map(p => p.value), [142, 150]);
  const ctg = rowPoints('ctg', { record }, from, to);
  assert.deepEqual(ctg.map(p => [p.label, p.warning]), [['Pathological CTG', 'Needs urgent review']]);
  assert.equal(rowPoints('news2', { record }, from, to).length, 0, 'a partial set has no NEWS2');

  // The pathological category stands out with the existing warning styles.
  const html = flowsheetPanel({ app: { state: {}, stamp: String, date: String, time: time => time.slice(11, 16) },
    span: flowsheetWindow('6h', 0, to), view: { mode: 'graph', range: '6h', offset: 0 }, now: to, signs: [], actions: '',
    data: [{ row: { id: 'ctg', label: 'CTG', group: 'Observations' }, points: ctg }] });
  assert.match(html, /class="fs-alert"/);
  assert.match(html, /flowsheet-dot flagged/);

  assert.equal(ctgRecord(record), pregnancy, 'the open pregnancy record takes the CTG');
  const running = { kind: 'labour', status: 'Active', entries: [] };
  assert.equal(ctgRecord({ specialties: [pregnancy, running] }), running, 'labour comes first while it runs');
  assert.equal(ctgRecord({ specialties: [] }), null);
});

test('CTG entries need a baseline and a category; a labour entry without a CTG needs the dilatation', () => {
  assert.throws(() => checkEntry('pregnancy', { time: ago(0), fetalHeart: 140, ctgDecelerations: 'None' }), /baseline fetal heart rate and the CTG category/);
  assert.throws(() => checkEntry('labour', { time: ago(0), ctgCategory: 'Normal' }), /baseline/);
  assert.throws(() => checkEntry('labour', { time: ago(0), fetalHeart: 140 }), /Cervical dilatation/);
  assert.ok(checkEntry('labour', { time: ago(0), fetalHeart: 140, ctgCategory: 'Normal' }));
  assert.ok(checkEntry('pregnancy', { time: ago(0), systolic: 150, diastolic: 100 }), 'a visit entry without CTG fields is unchanged');
});

test('reflexes and clonus are optional observation codes, validated and kept out of the NEWS2 set', () => {
  const record = { patient: { id: maya }, vitals: [] };
  const draft = draftVitals(record, { time: ago(0), values: { reflexes: 'brisk', clonusBeats: 3 } });
  assert.deepEqual(draft.values, { reflexes: 'brisk', clonusBeats: 3 });
  assert.equal(hasVitalSigns(draft.values), false, 'a reflex check alone is not the latest set of vital signs');
  assert.throws(() => draftVitals(record, { time: ago(0), values: { reflexes: 'wobbly' } }), /reflexes from the list/);
  for (const clonusBeats of [2.5, 25, -1, '3']) assert.throws(() => draftVitals(record, { time: ago(0), values: { clonusBeats } }), /Clonus/);
  const points = rowPoints('reflexes', { record: { patient: { id: maya }, vitals: [{ id: 'OBS-1', time: ago(1), values: { reflexes: 'absent', clonusBeats: 0 } }] } }, ago(2), ago(0));
  assert.deepEqual(points.map(p => [p.label, p.warning, p.vitalsId]), [['Absent', 'Possible magnesium toxicity', 'OBS-1']]);
  const clonus = rowPoints('clonusBeats', { record: { patient: { id: maya }, vitals: [{ id: 'OBS-1', time: ago(1), values: { clonusBeats: 0 } }, { id: 'OBS-2', time: ago(0.5), values: { clonusBeats: 4 } }] } }, ago(2), ago(0));
  assert.deepEqual(clonus.map(p => [p.value, p.warning]), [[0, undefined], [4, 'Clonus present']]);
});

test('EHR API: a midwife records a CTG in the pregnancy record, then in the labour record; invalid values and other roles are refused', async () => {
  const app = await fixture();
  try {
    const midwife = await app.as('demo-maret'), physio = await app.as('demo-katrin');
    await midwife(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    let { data } = await midwife('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'pregnancy', values: { lmp: '2026-04-20', gravida: 1, para: 0 } });
    const pregnancy = latest(data, nora, 'pregnancy');
    const ctg = { time: ago(0.5), fetalHeart: 140, contractions: 0, ctgVariability: '5–25 bpm', ctgAccelerations: 'Yes', ctgDecelerations: 'None', ctgCategory: 'Normal', note: 'Reactive trace.' };
    const entry = (user, id, version, values) => user(`/specialties/${id}/entry`, 'POST', { expectedVersion: version, entry: values });
    assert.equal((await entry(midwife, pregnancy.id, 1, { ...ctg, ctgCategory: 'Fine' })).status, 400, 'category from the list');
    assert.equal((await entry(midwife, pregnancy.id, 1, { ...ctg, fetalHeart: 300 })).status, 400, 'baseline in range');
    assert.equal((await entry(midwife, pregnancy.id, 1, { ...ctg, ctgCategory: null })).status, 400, 'a CTG needs its category');
    assert.equal((await entry(midwife, pregnancy.id, 1, { ...ctg, ctgDecelerations: 'Sometimes' })).status, 400);
    assert.equal((await entry(physio, pregnancy.id, 1, ctg)).status, 403, 'a physiotherapist records no CTG');
    let response = await entry(midwife, pregnancy.id, 1, ctg);
    assert.equal(response.status, 200);
    data = response.data;
    assert.deepEqual(latest(data, nora, 'pregnancy').entries.map(item => [item.ctgCategory, item.fetalHeart, item.by]), [['Normal', 140, 'Maret Lill']]);
    const record = data.records.find(item => item.patient.id === nora);
    assert.deepEqual(rowPoints('ctg', { record }, ago(1), ago(-0.1)).map(p => p.label), ['Normal CTG']);
    assert.deepEqual(rowPoints('fetalHeart', { record }, ago(1), ago(-0.1)).map(p => p.value), [140]);

    ({ data } = await midwife('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'labour', values: { onset: 'Induced', start: ago(1) } }));
    const labour = latest(data, nora, 'labour');
    assert.equal((await entry(midwife, labour.id, 1, { time: ago(0.2), fetalHeart: 138 })).status, 400, 'a labour entry without a CTG needs the dilatation');
    response = await entry(midwife, labour.id, 1, { time: ago(0.2), fetalHeart: 110, ctgVariability: '<5 bpm', ctgAccelerations: 'No', ctgDecelerations: 'Late', ctgCategory: 'Pathological' });
    assert.equal(response.status, 200);
    assert.equal(ctgRecord(response.data.records.find(item => item.patient.id === nora)).id, labour.id);
    const history = (await midwife(`/patients/${nora}/history`)).data.history.filter(item => item.entityId === labour.id);
    assert.ok(history.some(item => item.after?.entries?.at(-1)?.ctgCategory === 'Pathological'), 'the CTG entry is in the revision history');
  } finally { await app.close(); }
});

test('EHR API: reflexes and clonus are saved with the observations and validated', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), record = response => response.data.records.find(item => item.patient.id === maya);
    const set = { patientId: maya, time: '2026-12-04T08:20:00.000Z', values: { systolic: 162, diastolic: 108, reflexes: 'brisk', clonusBeats: 0 } };
    assert.equal((await doctor('/vitals', 'POST', { ...set, values: { reflexes: 'jumpy' } })).status, 400);
    assert.equal((await doctor('/vitals', 'POST', { ...set, values: { clonusBeats: 1.5 } })).status, 400);
    const response = await doctor('/vitals', 'POST', set);
    assert.equal(response.status, 200);
    const saved = record(response).vitals.find(item => item.id.startsWith('OBS-'));
    assert.deepEqual([saved.values.reflexes, saved.values.clonusBeats], ['brisk', 0]);
  } finally { await app.close(); }
});
