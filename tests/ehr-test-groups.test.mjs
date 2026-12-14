import test from 'node:test';
import assert from 'node:assert/strict';
import { panels, labPackages, cataloguePanel, testLabels, testGroups, bloodCountPanels, draftOrder, selectedTestIds, splitOrderCommand } from '../ehr/model.js';

test('packages contain multiple orderable analyses, preserve linked tests and produce valid orders', () => {
  const available = labPackages.filter(cataloguePanel);
  assert.ok(available.length >= 10);
  const combinations = new Set();
  for (const item of available) {
    assert.ok(testGroups(item.testIds).length > 1, item.label);
    assert.deepEqual(new Set(selectedTestIds(item.testIds)), new Set(item.testIds));
    const groups = splitOrderCommand({ testIds: item.testIds, timing: 'now', priority: 'routine' });
    assert.equal(groups.length, 1, item.label);
    const draft = draftOrder(groups[0]);
    assert.deepEqual(testLabels(draft.testIds).sort(), testLabels(item.testIds).sort());
    assert.equal(draft.labRoute, 'in-house');
    combinations.add(draft.testIds.join());
  }
  assert.equal(combinations.size, available.length);
  assert.ok(available.every(item => !['fbc', 'fbcdiff', 'fbcdiffret', 'creagfr', 'crp'].includes(item.id)));
});

test('new lab orders resolve component shortcuts to one count and link creatinine in both directions', () => {
  for (const [index, id] of ['hb', 'neut', 'ret'].entries()) {
    const panel = bloodCountPanels[index];
    const draft = draftOrder({ testIds: [id, 'wbc'], timing: 'now', priority: 'routine' });
    assert.equal(draft.panelId, panel.id);
    assert.deepEqual(testLabels(draft.testIds), [panel.shortLabel]);
    assert.deepEqual(selectedTestIds(draft.testIds), draft.testIds);
  }
  for (const id of ['creatinine', 'egfr']) {
    const draft = draftOrder({ testIds: [id], urgentTestIds: [id], timing: 'now', priority: 'routine' });
    assert.deepEqual(draft.testIds, ['creatinine', 'egfr']);
    assert.deepEqual([draft.priority, draft.urgentTestIds], ['urgent', undefined], 'cito on the linked pair makes the whole order urgent');
    assert.deepEqual(testLabels(draft.testIds), ['Creatinine + eGFR']);
  }
});

test('a blood count shows as CBC or CBC-5Diff, not its components', () => {
  const fbc = panels.find(item => item.id === 'fbc').testIds, diff = panels.find(item => item.id === 'fbcdiff').testIds;
  assert.deepEqual(testLabels(fbc), ['CBC']);
  assert.deepEqual(testLabels([...diff, 'crp']), ['CBC-5Diff', 'CRP']);
  assert.deepEqual(testLabels(['hb', 'crp']), ['Hb', 'CRP'], 'an incomplete count stays as single tests');
  assert.deepEqual(testGroups(diff)[0].ids, diff);
});
