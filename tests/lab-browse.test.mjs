import test from 'node:test';
import assert from 'node:assert/strict';
import { searchCatalogues } from '../server/ehr-catalogue-search.mjs';
import { catalogueTest, configuredTests, labIdForCode, orderGroups, panelForAnalyte } from '../ehr/model.js';
import { labDomains, sample } from '../ehr/catalogue-data.js';

function browse(system, filter = '') {
  const ids = [];
  let groups;
  for (let page = 0; ; page++) {
    const result = searchCatalogues({ kind: 'lab-browse', system, filter, page }, {});
    groups ??= result.groups;
    assert.ok(result.rows.length <= 40);
    result.rows.forEach((id, i) => {
      if (filter) assert.equal(result.rowGroups[i], filter);
      if (result.details[i]) assert.equal(id, labIdForCode(result.details[i][0]));
      else assert.ok(configuredTests[id] || orderGroups.some(panel => 'panel:' + panel.id === id));
      ids.push(id);
    });
    if (ids.length === result.total) break;
    assert.ok(result.rows.length && ids.length < result.total);
  }
  assert.equal(new Set(ids).size, ids.length);
  return { ids, groups };
}

test('all group filters partition the complete orderable catalogue without repeats', () => {
  for (const system of ['all', 'elhr']) {
    const { ids, groups } = browse(system);
    assert.deepEqual(groups.flatMap(({ id, count }) => {
      const group = browse(system, id);
      assert.equal(group.ids.length, count);
      return group.ids;
    }), ids);
    assert.deepEqual(browse(system, 'unknown').ids, []);
  }
  const registry = browse('elhr').ids;
  const local = Object.keys(configuredTests).filter(id => catalogueTest(id) && !panelForAnalyte(id));
  assert.deepEqual(new Set(browse('all').ids), new Set([...local, ...registry]));
  assert.equal(registry.length, searchCatalogues({ kind: 'lab' }, {}).total);
});

test('cardiac, hormone, glucose, tumour, drug and iron groups are distinct', () => {
  const expected = { cardiac: ['troponin', 'ck', 'ntprobnp'], hormones: ['tsh', 'hcg', 'pth'],
    glucose: ['glucose', 'pocglucose', 'hba1c'], tumour: ['cea', 'ca199'],
    drug: ['tacrolimus', 'ciclosporin', 'vancomycin', 'gentamicin', 'paracetamol', 'ethanol', 'salicylate'], iron: ['ferritin', 'tsat'] };
  for (const [group, ids] of Object.entries(expected)) {
    assert.deepEqual(browse('all', group).ids.filter(id => configuredTests[id]), ids);
  }
});

test('microbiology and immunology include their registry domains alongside local tests', () => {
  for (const [group, local, domain] of [['microbiology', 'culture', 'MB'], ['immunology', 'ttgiga', 'AU']]) {
    const { ids } = browse('all', group);
    assert.equal(ids.includes(local), catalogueTest(local));
    // Local cultures stay orderable in full catalogue mode even without a registry entry.
    if (group === 'microbiology') for (const id of ['culture', 'bloodculture', 'flupcr']) assert.ok(ids.includes(id === 'flupcr' ? 'panel:fluab' : id) && catalogueTest(id), id);
    if (!sample) {
      const registry = browse('elhr', group).ids;
      assert.ok(registry.length > 40);
      assert.ok(registry.some(id => labDomains[id.slice(5)] === domain));
      assert.ok(registry.every(id => ids.includes(id)));
    }
  }
});
