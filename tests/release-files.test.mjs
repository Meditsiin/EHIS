import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { browserAssets, build, verifyBuild } from '../scripts/release-files.mjs';
import { workflowFiles } from '../server/ehr-workflows.mjs';

test('a packaged release matches its sources and API, excludes local reports and replaces stale files', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'ehis-package-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const put = (file, value = file) => writeFile(path.join(root, file), value);
  for (const dir of ['docs', 'ehr/portal', 'ehr/reference', '.local-data', 'server', 'scripts', 'dist/ehr']) await mkdir(path.join(root, dir), { recursive: true });
  for (const entry of await readdir(new URL('../docs/', import.meta.url), { withFileTypes: true }))
    if (entry.isFile()) await put('docs/' + entry.name);
  await mkdir(path.join(root, 'docs/workflows'));
  for (const file of workflowFiles) await put(file);
  await put('docs/workflows/local-review.md');
  for (const file of ['LICENSE', 'LICENSE-SERVICES.md', 'THIRD_PARTY_DATA.md', 'CHANGELOG.md', 'package-lock.json', 'scripts/serve.mjs', 'scripts/serve-cluster.mjs', 'scripts/build.mjs',
    'scripts/release-files.mjs', 'server/ehr-api.mjs', 'ehr/index.html', 'ehr/portal/index.html', 'ehr/staff-session.js',
    'docs/local-review.md', 'dist/ehr/obsolete.js']) await put(file);
  const extracts = ['ehr/ehis-snomed.json', 'ehr/ehis-lab-tariffs.json', 'ehr/reference/rhk10.json', 'ehr/national-services.js', 'ehr/national-products.js', '.local-data/ehis-catalogues.json'];
  for (const file of extracts) await put(file);
  await put('ehr/catalogue-samples.js');
  for (const source of browserAssets.values()) {
    await mkdir(path.join(root, path.dirname(source)), { recursive: true });
    await put(source);
  }
  await put('package.json', '{"name":"example","version":"0.1.0"}');
  const id = await build(root);
  for (const [asset, source] of browserAssets) assert.equal(await readFile(path.join(root, 'dist', asset), 'utf8'), source);
  for (const file of workflowFiles) assert.equal(await readFile(path.join(root, 'dist', file), 'utf8'), file);
  await assert.rejects(readFile(path.join(root, 'dist/docs/workflows/local-review.md')), { code: 'ENOENT' });
  for (const file of ['LICENSE', 'LICENSE-SERVICES.md'])
    assert.equal(await readFile(path.join(root, 'dist', file), 'utf8'), file);
  assert.equal(JSON.parse(await readFile(path.join(root, 'dist/build.json'), 'utf8')).version, '0.1.0');
  assert.match(id, /^[0-9a-f]{64}$/);
  assert.equal(await verifyBuild(root), id);
  assert.equal(await build(root), id);
  for (const file of ['dist/ehr/obsolete.js', 'dist/docs/local-review.md', ...extracts.map(file => 'dist/' + file)])
    await assert.rejects(readFile(path.join(root, file)), { code: 'ENOENT' });
  assert.equal(await readFile(path.join(root, 'dist/ehr/catalogue-samples.js'), 'utf8'), 'ehr/catalogue-samples.js');
  assert.equal(await readFile(path.join(root, 'dist/ehr/staff-session.js'), 'utf8'), 'ehr/staff-session.js');
  await put('dist/ehr/unexpected.js');
  await assert.rejects(verifyBuild(root), /differ/);
  assert.equal(await build(root), id);
  await put('dist/ehr/staff-session.js', 'earlier');
  await assert.rejects(verifyBuild(root), /differ/);
  assert.equal(await build(root), id);
  await put('server/ehr-api.mjs', 'updated');
  await assert.rejects(verifyBuild(root), /differ/);
  const updated = await build(root);
  assert.notEqual(updated, id);
  await put('ehr/staff-session.js', 'newer');
  await assert.rejects(verifyBuild(root), /differ/);
  await rm(path.join(root, 'docs/security.md'));
  await assert.rejects(build(root), { code: 'ENOENT' });
  assert.equal(JSON.parse(await readFile(path.join(root, 'dist/build.json'), 'utf8')).buildId, updated);
});
