import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateScore, findScore, prefillScore } from '../ehr/scores.js';
import { translate } from '../ehr/i18n.js';

const definition = findScore({}, 'naranjo');
const answers = overrides => ({ ...Object.fromEntries(definition.items.map(item => [item.id, 2])), ...overrides });
const score = overrides => calculateScore(definition, answers(overrides));

test('Naranjo uses the published points for each explicit answer and does not infer answers', () => {
  const points = [[1, 0, 0], [2, -1, 0], [1, 0, 0], [2, -1, 0], [-1, 2, 0], [-1, 1, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0]];
  assert.equal(definition.items.length, 10);
  for (const [index, expected] of points.entries()) for (const [answer, total] of expected.entries()) {
    assert.equal(score({ ['q' + (index + 1)]: answer }).total, total, `Question ${index + 1}, answer ${answer}`);
  }
  assert.deepEqual(prefillScore(definition, { allergies: ['Penicillin · rash'] }), {});
  assert.equal(score({}).total, 0, 'Explicitly unknown answers are zero points');
  assert.throws(() => calculateScore(definition, {}), /Answer every item/);
  for (const invalid of [null, '0', -1, 3]) assert.throws(() => score({ q1: invalid }), /Answer every item/);
  assert.throws(() => score({ extra: 0 }), /unknown item/);
});

test('Naranjo classifies the full range and every probability boundary', () => {
  for (const [values, total, band] of [
    [{ q2: 1, q4: 1, q5: 0, q6: 0 }, -4, 'Doubtful'],
    [{}, 0, 'Doubtful'],
    [{ q1: 0 }, 1, 'Possible'],
    [{ q2: 0, q5: 1 }, 4, 'Possible'],
    [{ q1: 0, q2: 0, q5: 1 }, 5, 'Probable'],
    [{ q1: 0, q2: 0, q3: 0, q4: 0, q5: 1 }, 8, 'Probable'],
    [{ q1: 0, q2: 0, q3: 0, q4: 0, q5: 1, q6: 1 }, 9, 'Definite'],
    [{ q1: 0, q2: 0, q3: 0, q4: 0, q5: 1, q6: 1, q7: 0, q8: 0, q9: 0, q10: 0 }, 13, 'Definite'],
  ]) {
    assert.equal(score(values).total, total);
    assert.equal(score(values).band, band);
  }
});

test('Naranjo prompts and probability bands have Estonian translations', () => {
  for (const label of [definition.label, definition.group, definition.note, ...definition.items.map(item => item.label), 'Do not know', ...definition.bands.map(band => band[1])]) {
    assert.notEqual(translate('et', label), label, label);
  }
});
