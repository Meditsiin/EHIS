import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sourceCache } from '../scripts/catalogue-cache.mjs';
import { readCatalogues, validate } from '../server/ehr-catalogues.mjs';
import { checkHostedCatalogueAccess } from '../server/ehr-security.mjs';

test('hosted full catalogues can rely on a private staff login only in the shared demo', () => {
  const staff = 'fictional staff password';
  checkHostedCatalogueAccess('demo', staff);
  checkHostedCatalogueAccess('demo', staff, 'separate audience');
  checkHostedCatalogueAccess('development', 'ehr-demo', 'separate audience');
  for (const password of [undefined, '', 'short', '        ', 'ehr-demo', ' ehr-demo '])
    assert.throws(() => checkHostedCatalogueAccess('demo', password), /EHR_DEMO_PASSWORD/);
  for (const environment of [undefined, 'development', 'test', 'production'])
    assert.throws(() => checkHostedCatalogueAccess(environment, staff), /EHR_CATALOGUE_PASSWORD/);
  assert.throws(() => checkHostedCatalogueAccess('demo', staff, 'short'), /12 characters/);
});

test('ordinary builds reuse every export and an explicit refresh keeps pinned sources', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ehis-reference-cache-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const requests = [];
  async function build(revision, { version = 'v1', refresh = false, commit = true } = {}) {
    const cache = sourceCache(dir, revision, refresh);
    requests.length = 0;
    for (const [source, rolling] of [['tehik/' + version, false], ['tariffs.xlsx', false], ['atc', true], ['elhr', true], ['packages', true]]) {
      const bytes = await cache.get(source, async () => {
        requests.push(source);
        return Buffer.from(source);
      }, rolling);
      assert.equal(bytes.toString(), source);
    }
    if (commit) await cache.save();
    return [...requests];
  }
  assert.equal((await build('1')).length, 5);
  assert.deepEqual(await build('1'), []);
  assert.deepEqual(await build('2'), ['atc', 'elhr', 'packages']);
  assert.deepEqual(await build('2', { refresh: true }), ['atc', 'elhr', 'packages']);
  assert.deepEqual(await build('2', { version: 'v2', commit: false }), ['tehik/v2']);
  assert.deepEqual(await build('2', { version: 'v2' }), ['tehik/v2']);
  assert.deepEqual(await build('2', { version: 'v2' }), []);
});

test('sample mode ignores any private snapshot and invalid configurations fail explicitly', async () => {
  assert.equal(await readCatalogues('sample'), null);
  await assert.rejects(readCatalogues('other'), /sample or full/);
  assert.throws(() => validate({}), /Incomplete catalogue/);
});
