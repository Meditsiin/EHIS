import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readRegistryArchive, sourceCache } from '../scripts/catalogue-cache.mjs';
import { readCatalogues, validate, validateBase } from '../server/ehr-catalogues.mjs';
import { checkHostedCatalogueAccess } from '../server/ehr-security.mjs';
import { privateCatalogue } from '../server/ehr-private-catalogues.mjs';

test('Render build and startup skip full imports in sample mode and reject a mistyped mode', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ehis-render-mode-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const offline = 'data:text/javascript,' + encodeURIComponent("globalThis.fetch = () => { throw Error('Publisher request') }");
  function run(mode, ...args) {
    const env = { ...process.env, XDG_CACHE_HOME: dir };
    if (mode === undefined) delete env.EHR_CATALOGUES;
    else env.EHR_CATALOGUES = mode;
    return spawnSync(process.execPath, ['--import', offline, 'scripts/refresh-references.mjs', ...args],
      { env, encoding: 'utf8', windowsHide: true });
  }
  for (const args of [['--render-build'], ['--render-start', '0'.repeat(64)]]) {
    for (const mode of ['sample', undefined]) {
      const result = run(mode, ...args);
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /Sample mode skips/);
    }
    const invalid = run('sampl', ...args);
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /sample or full/);
  }
  const full = run('full', '--render-build');
  assert.notEqual(full.status, 0);
  assert.match(full.stderr, /Publisher request/);
});

test('optional catalogues prefer a mounted file and reject invalid contents without exposing them', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ehis-catalogue-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const local = await mkdtemp(path.join(dir, 'local-'));
  const name = 'ehis-snomed.json';
  const read = () => privateCatalogue(name, [dir, local]);
  assert.equal(read(), undefined);
  await writeFile(path.join(local, name), '[{"label":"Training"}]');
  assert.equal(read()[0].label, 'Training');
  await writeFile(path.join(dir, name), '[]');
  assert.deepEqual(read(), []);
  await writeFile(path.join(dir, name), 'incomplete private file');
  assert.throws(read, { message: 'Invalid JSON in ' + name });
});

test('Render accepts only the expected registry archive from the runtime mount or service root', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ehis-render-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = await mkdtemp(path.join(dir, 'root-'));
  const data = Buffer.from('fictional registry export');
  const sha = createHash('sha256').update(data).digest('hex');
  const read = () => readRegistryArchive(sha, [dir, root]);
  await assert.rejects(read(), /Missing ravimiregister.b64/);
  await writeFile(path.join(root, 'ravimiregister.b64'), data.toString('base64') + '\n');
  assert.deepEqual(await read(), data);
  const mounted = path.join(dir, 'ravimiregister.b64');
  await writeFile(mounted, data.subarray(0, 5).toString('base64'));
  await assert.rejects(read(), /SHA-256/);
  await writeFile(mounted, data.toString('base64'));
  assert.deepEqual(await read(), data);
});

test('a prepared base cannot replace a full snapshot without both medicine exports', () => {
  const data = { catalogues: Array(95), tariffs: Array(2500), exams: Array(1000) };
  for (const key of ['rhk10', 'ncsp', 'rfk', 'elhr']) data[key] = { key, rows: Array(37000) };
  validateBase(data);
  assert.throws(() => validate(data), /atc/);
  data.atc = { key: 'atc', rows: Array(5800) };
  assert.throws(() => validate(data), /medicine/);
  data.products = Array(8000);
  assert.equal(validate(data), data);
});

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
