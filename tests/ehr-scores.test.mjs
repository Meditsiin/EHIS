import test from 'node:test';
import assert from 'node:assert/strict';
import { builtInScores, calculateScore, editableScore, findScore, parseCustomScore, prefillScore, prefillSources, partialScore, scoreAdvice, scoreItemAdvice } from '../ehr/scores.js';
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

test('bedside scales: 4AT, pupils, Barthel and GUSS bands, a quick total within the scale and a running total', () => {
  const fourat = findScore({}, 'fourat'), pupils = findScore({}, 'pupils'), barthel = findScore({}, 'barthel'), guss = findScore({}, 'guss');
  assert.deepEqual([calculateScore(fourat, { alertness: 0, amt4: 0, attention: 0, acute: 0 }).band, calculateScore(fourat, { alertness: 1, amt4: 2, attention: 2, acute: 1 }).total], ['Delirium or severe cognitive impairment unlikely', 12]);
  assert.equal(calculateScore(fourat, { total: 7 }).band, 'Possible delirium', 'a total alone');
  assert.throws(() => calculateScore(fourat, { total: 13 }), /from 0 to 12/);
  assert.throws(() => calculateScore(findScore({}, 'gcs'), { total: 15 }), /unknown item/, 'only scales marked for a quick total');
  assert.deepEqual(partialScore(findScore({}, 'braden'), { sensory: 1, moisture: 2 }), { sum: 5, answered: 2, count: findScore({}, 'braden').items.length });

  const eyes = values => calculateScore(pupils, values).band;
  assert.deepEqual([eyes({ rightSize: 2, rightReaction: 0, leftSize: 2, leftReaction: 0 }), eyes({ rightSize: 4, rightReaction: 0, leftSize: 2, leftReaction: 0 }), eyes({ rightSize: 5, rightReaction: 2, leftSize: 2, leftReaction: 1 })],
    ['Equal, brisk', 'Unequal or sluggish', 'Fixed pupil']);
  assert.throws(() => eyes({ rightSize: 2, rightReaction: 0, leftSize: 2 }), /Answer every item/);

  const all = level => Object.fromEntries(barthel.items.map(item => [item.id, level ? item.options.length - 1 : 0]));
  const elsa = { feeding: 1, bathing: 0, grooming: 0, dressing: 1, bowels: 2, bladder: 1, toilet: 1, transfers: 1, mobility: 0, stairs: 0 };
  assert.deepEqual([calculateScore(barthel, all(true)).total, calculateScore(barthel, all(true)).band, calculateScore(barthel, elsa).total, calculateScore(barthel, elsa).band, calculateScore(barthel, all(false)).band],
    [100, 'Independent', 35, 'Severe dependency', 'Total dependency']);
  assert.match(scoreAdvice('guss', calculateScore(guss, { indirect: 5, semisolid: 3, liquid: 0, solid: 0 }).band), /^Nil by mouth until the speech and language therapist’s assessment/, 'severe dysphagia keeps the patient nil by mouth');
  assert.equal(scoreAdvice('guss', calculateScore(guss, { indirect: 5, semisolid: 5, liquid: 5, solid: 5 }).band), null);
});

test('poisoning and withdrawal scores: CIWA-Ar bands, the ASQ screen, the paracetamol line and King’s College criteria', () => {
  const ciwa = findScore({}, 'ciwaar'), asq = findScore({}, 'asq'), line = findScore({}, 'paracetamolLine'), kcc = findScore({}, 'kcc');
  const zero = Object.fromEntries(ciwa.items.map(item => [item.id, 0]));
  assert.deepEqual([9, 10, 18, 19].map(total => calculateScore(ciwa, { total }).band), ['Minimal withdrawal', 'Moderate withdrawal', 'Moderate withdrawal', 'Severe withdrawal']);
  assert.equal(calculateScore(ciwa, { ...zero, tremor: 3, sweats: 2, anxiety: 4, agitation: 2, headache: 1, nausea: 2 }).total, 14);
  assert.throws(() => calculateScore(ciwa, { total: 68 }), /from 0 to 67/);
  // Unscored CIWA-Ar items are saved as not scored; the total counts the scored ones. Complete scales stay complete.
  const partial = calculateScore(ciwa, { tremor: 3, sweats: 2, anxiety: 4 });
  assert.deepEqual([partial.total, partial.notScored.length], [9, 7]);
  assert.equal(calculateScore(ciwa, zero).notScored, undefined);
  assert.throws(() => calculateScore(ciwa, {}), /at least one item/);
  assert.throws(() => calculateScore(findScore({}, 'fourat'), { alertness: 0 }), /Answer every item/);
  assert.match(scoreAdvice('ciwaar', 'Severe withdrawal'), /call the doctor/);
  // PHQ-9 item 9 asks for a suicide risk assessment whatever the total; the other items do not.
  assert.deepEqual(scoreItemAdvice('phq9', { q1: 3, q9: 0 }), []);
  assert.match(scoreItemAdvice('phq9', { q9: 2 })[0], /assess suicide risk today/);
  assert.deepEqual(scoreItemAdvice('ciwaar', { q9: 3 }), []);
  const no = { wished: 0, better: 0, thoughts: 0, tried: 0, acute: 0 };
  for (const id of ['wished', 'better', 'thoughts', 'tried']) assert.throws(() => calculateScore(asq, { ...no, [id]: 1 }), /positive ASQ/);
  assert.deepEqual([calculateScore(asq, no).display, calculateScore(asq, { ...no, tried: 1, acute: 1 }).display, calculateScore(asq, { wished: 1, better: 1, thoughts: 1, tried: 1, acute: 2 }).band],
    ['Negative screen', 'Non-acute positive screen', 'Acute positive screen']);
  assert.equal(calculateScore(line, { ingestion: 1 }).band, 'Line does not apply: treat regardless of the level', 'staggered ingestion needs no level');
  assert.deepEqual([calculateScore(line, { ingestion: 0, hours: 8, paracetamol: 40 }).band, calculateScore(line, { ingestion: 0, hours: 8, paracetamol: 60 }).band], ['Below the treatment line', 'At or above the treatment line: treat']);
  const time = '2027-03-12T05:00:00Z', labs = { observations: [['ph', 7.38], ['inr', 2.1], ['creatinine', 74], ['lactate', 1.8]].map(([testId, value]) => ({ time, testId, value })) };
  const values = prefillScore(kcc, {}, labs);
  assert.deepEqual(values, { ph: 7.38, inr: 2.1, creatinine: 74, lactate: 1.8 });
  assert.equal(calculateScore(kcc, { ...values, encephalopathy: 0 }).band, 'Criteria not met');
  assert.equal(calculateScore(kcc, { ...values, ph: 7.25, encephalopathy: 0 }).band, 'Criteria met: discuss transplant with the liver unit');
});
