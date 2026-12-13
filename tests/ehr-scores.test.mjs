import test from 'node:test';
import assert from 'node:assert/strict';
import { builtInScores, calculateScore, editableScore, findScore, parseCustomScore, prefillScore, prefillSources } from '../ehr/scores.js';
import { translate } from '../ehr/i18n.js';

const child = findScore({}, 'childpugh'), meld = findScore({}, 'meldna');
const low = { bilirubin: 30, albumin: 36, inr: 1.6, ascites: 0, encephalopathy: 0 };
const normal = { bilirubin: 17.1, creatinine: 88.4, inr: 1, sodium: 137, dialysis: 0 };

test('Child-Pugh uses SI thresholds, five explicit inputs and classes A to C', () => {
  const score = changes => calculateScore(child, { ...low, ...changes });
  for (const [field, samples] of Object.entries({
    bilirubin: [34.1, 34.2, 51.3, 51.4], albumin: [35.1, 35, 28, 27.9], inr: [1.69, 1.7, 2.3, 2.31],
    ascites: [0, 1, 1, 2], encephalopathy: [0, 1, 1, 2],
  })) assert.deepEqual(samples.map(value => score({ [field]: value }).total), [5, 6, 6, 7], field);
  for (const [answers, total, band] of [
    [{}, 5, 'Class A'], [{ ascites: 1 }, 6, 'Class A'], [{ ascites: 2 }, 7, 'Class B'],
    [{ ascites: 2, encephalopathy: 2 }, 9, 'Class B'], [{ ascites: 2, encephalopathy: 2, albumin: 30 }, 10, 'Class C'],
    [{ bilirubin: 60, albumin: 20, inr: 3, ascites: 2, encephalopathy: 2 }, 15, 'Class C'],
  ]) assert.deepEqual([score(answers).total, score(answers).band], [total, band]);
});

test('2016 MELD-Na converts SI units, rounds before adjustment and applies dialysis, sodium and score limits', () => {
  const total = changes => calculateScore(meld, { ...normal, ...changes }).total;
  assert.equal(total({ bilirubin: 5, creatinine: 40, inr: 0.8, sodium: 120 }), 6);
  assert.equal(total({ inr: 1.55, sodium: 125 }), 11);
  assert.equal(total({ inr: 1.6, sodium: 125 }), 23);
  assert.equal(total({ inr: 1.6, sodium: 118 }), 23);
  assert.equal(total({ inr: 1.6, sodium: 150 }), 12);
  assert.equal(total({ dialysis: 1 }), 20);
  assert.equal(total({ creatinine: 800 }), 20);
  assert.equal(total({ bilirubin: 45, inr: 1.8, creatinine: 110, sodium: 130 }), 24);
  assert.equal(total({ bilirubin: 45, inr: 1.8, creatinine: 110, sodium: 130, dialysis: 1 }), 32);
  assert.equal(total({ bilirubin: 500, creatinine: 400, inr: 5, sodium: 125 }), 40);
});

test('liver scores reject missing and invalid answers and prefill only available matching lab results', () => {
  const time = '2026-12-01T10:00:00Z';
  const record = { observations: [
    { time, testId: 'bilirubin', value: 45 }, { time: '2026-11-29T10:00:00Z', testId: 'bilirubin', value: 80 },
    { time, testId: 'inr', value: 1.8, status: 'Amended' }, { time, testId: 'albumin', value: 32 },
    { time, testId: 'creatinine', value: 1.5, unit: 'mg/dL' }, { time, testId: 'sodium', value: 120, status: 'Entered in error' },
  ] };
  assert.deepEqual(prefillScore(child, {}, record), { bilirubin: 45, inr: 1.8, albumin: 32 });
  assert.deepEqual(prefillScore(meld, {}, record), { bilirubin: 45, inr: 1.8 });
  assert.deepEqual(prefillSources(meld, {}, record).bilirubin, { label: 'Latest lab result', detail: '45 µmol/L', time });
  for (const [definition, values] of [[child, low], [meld, normal]]) {
    for (const key of Object.keys(values)) for (const invalid of [undefined, -1, false, NaN, Infinity, '0', 100000]) {
      assert.throws(() => calculateScore(definition, { ...values, [key]: invalid }), { status: 400 });
    }
    for (const key of [definition.label, definition.note, definition.group, ...definition.items.map(item => item.label), ...definition.bands.map(band => band[1])]) {
      if (key !== 'INR') assert.notEqual(translate('et', key), key);
    }
  }
});

test('every built-in can be edited and copied with identical results, displays, bands and prefill', () => {
  for (const base of builtInScores) {
    const copy = { ...parseCustomScore(JSON.parse(JSON.stringify(editableScore(base)))), id: 'custom-copy' };
    for (const high of [false, true]) {
      const values = Object.fromEntries(base.items.map(item => [item.id, item.options ? high ? item.options.length - 1 : 0 : item.points !== undefined ? high : high ? item.max : item.min]));
      assert.deepEqual(calculateScore(copy, values), calculateScore(base, values), base.id);
    }
    const patient = { age: 70, weightKg: 80, heightCm: 174, sex: 'Female' };
    const chart = { observations: [{ testId: 'creatinine', value: 100 }], vitals: [{ values: { systolic: 130, heartRate: 80 } }] };
    assert.deepEqual(prefillScore(copy, patient, chart), prefillScore(base, patient, chart), base.id);
  }
});

test('declarative scoring combines chart bindings, conditional math, formatted results and separate band formulas', () => {
  const field = (id, binding, unit) => ({ id, label: id, min: 0, max: 500, step: 0.1, binding, unit });
  const definition = parseCustomScore({ label: 'Example', items: [
    field('age', 'patient:age', 'years'), field('hr', 'vital:heartRate', '/min'), field('gcs', 'score:gcs', ''),
    field('na', 'lab:sodium', 'mmol/L'), { id: 'ht', label: 'Hypertension', points: 2, binding: 'diagnosis:I1' },
  ], formula: 'base = if(age >= 65 && ht, points, 0)\nbase + round(hr / 10) + gcs + (140 - na)', bandFormula: 'total - base',
  format: '{total} ({base})', bands: [[0, 'First', 'teal'], [25, 'Second', 'amber']] });
  const patient = { age: 68 };
  const values = prefillScore(definition, patient, { patient, vitals: [{ values: { heartRate: 80 } }], observations: [{ testId: 'sodium', value: 138 }],
    diagnoses: [{ code: 'I10' }], scores: [{ scoreId: 'gcs', total: 15, correction: { total: 14 } }] });
  assert.deepEqual(values, { age: 68, hr: 80, gcs: 14, na: 138, ht: true });
  assert.deepEqual(calculateScore(definition, values), { total: 26, display: '26 (2)', band: 'First', tone: 'teal' });
  assert.throws(() => parseCustomScore({ ...definition, items: [field('na', 'lab:sodium', 'mg/dL')] }), /unit/);
});

test('invalid programs and non-finite results are rejected, and if only evaluates the chosen branch', () => {
  const make = formula => parseCustomScore({ ...editableScore(meld), formula });
  for (const formula of ['badName', 'inr +', 'inr.foo', 'cos(1)', 'max(1)', 'total', 'b = b + 1\nb', '('.repeat(50) + '1' + ')'.repeat(50)]) {
    assert.throws(() => make(formula), /formula/);
  }
  assert.throws(() => calculateScore(make('1 / (inr - 1)'), normal), /finite/);
  assert.equal(calculateScore(make('if(inr == 1, 2, 1 / (inr - 1))'), normal).total, 2);
});
