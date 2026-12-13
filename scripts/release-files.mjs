// Only files intended for distribution belong in the static package. In particular,
// local review reports and deployment records do not travel with the manuals.
import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { workflowFiles } from '../server/ehr-workflows.mjs';

const manuals = ['cbom.json', 'sbom.cdx.json', 'security.md', 'ehr-database.md',
  'tehniline-kirjeldus.md', 'kasutusjuhend.md', 'disaster-recovery.md', 'hospital-membership.md',
  'hospital-incident-response.md', 'privacy-governance.md', 'external-assessment.md',
  'browser-restore.md', 'emr-mvp-plan.md', 'emr-round2-plan.md'];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Only these browser assets are public from installed packages. Ship the same bytes in dist.
export const browserAssets = new Map([
  ['ehr/vendor/zxing.js', 'node_modules/@zxing/library/umd/index.min.js'],
  ['ehr/vendor/zxing-license.md', 'node_modules/@zxing/library/LICENSE'],
  ['ehr/vendor/ts-custom-error-license.md', 'node_modules/ts-custom-error/LICENSE'],
]);

// Also reject extracts left over from the original in-tree importers.
export function isCatalogueExtract(file) {
  if (/(?:^|\/)(?:ehis-lab-tariffs|ehis-snomed)\.json$/i.test(file)) return true;
  return /^ehr\/(?:reference\/.*\.json|national-(?:products|services)\.js)$/i.test(file);
}

async function files(dir, prefix = '') {
  if (!(await lstat(dir)).isDirectory()) throw new Error('Expected a directory: ' + dir);
  const names = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) names.push(...await files(path.join(dir, entry.name), name + '/'));
    else if (entry.isFile()) names.push(name);
    else throw new Error('Unexpected non-file in release: ' + name);
  }
  return names;
}

async function hashes(root, names, sources = new Map()) {
  const values = {};
  for (const name of names.sort()) {
    const source = path.join(root, sources.get(name) ?? name);
    if (!(await lstat(source)).isFile()) throw new Error('Expected a file: ' + name);
    values[name] = digest(await readFile(source));
  }
  return values;
}

async function manifest(root) {
  const { name, version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const assets = (await files(path.join(root, 'ehr'), 'ehr/')).filter(file =>
    !isCatalogueExtract(file) && /\.(?:html|css|js|json|md|png|svg)$/.test(file));
  assets.push('LICENSE', 'LICENSE-SERVICES.md', 'THIRD_PARTY_DATA.md', 'CHANGELOG.md', ...manuals.map(file => 'docs/' + file), ...workflowFiles);
  const runtime = (await files(path.join(root, 'server'), 'server/')).filter(file => file.endsWith('.mjs') || file.endsWith('.sql'));
  runtime.push('package.json', 'package-lock.json', 'scripts/serve.mjs', 'scripts/serve-cluster.mjs', 'scripts/release-files.mjs', 'scripts/build.mjs');
  assets.push(...browserAssets.keys());
  const inputs = { name, version, assets: await hashes(root, assets, browserAssets), runtime: await hashes(root, runtime) };
  return { buildId: digest(JSON.stringify(inputs)), ...inputs };
}

async function checkFolder(folder, expected) {
  const actual = await hashes(folder, (await files(folder)).filter(name => name !== 'build.json'));
  const recorded = JSON.parse(await readFile(path.join(folder, 'build.json'), 'utf8'));
  if (JSON.stringify(recorded) !== JSON.stringify(expected) || JSON.stringify(actual) !== JSON.stringify(expected.assets))
    throw new Error('Release files differ from the current source or manifest. Run npm run build.');
}

export async function verifyBuild(root) {
  const expected = await manifest(root);
  await checkFolder(path.join(root, 'dist'), expected);
  return expected.buildId;
}

export async function build(root) {
  root = await realpath(root);
  const output = path.join(root, 'dist');
  const expected = await manifest(root);
  const previous = await lstat(output).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (previous) {
    if (!previous.isDirectory()) throw new Error('Expected dist to be a local directory.');
    try { await checkFolder(output, expected); return expected.buildId; }
    catch { /* Rebuild in a new directory. Preserve the previous output for rollback. */ }
  }
  const scratch = path.join(root, '.local-preview');
  await mkdir(scratch, { recursive: true });
  if (!(await lstat(scratch)).isDirectory() || await realpath(scratch) !== scratch) throw new Error('Expected local build storage.');
  const stage = await mkdtemp(path.join(scratch, 'build-'));
  const staged = path.join(stage, 'next');
  const backup = path.join(stage, 'previous');
  try {
    for (const name of Object.keys(expected.assets)) {
      const target = path.join(staged, name);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(path.join(root, browserAssets.get(name) ?? name), target);
    }
    await writeFile(path.join(staged, 'build.json'), JSON.stringify(expected, null, 2) + '\n');
    await checkFolder(staged, expected);
    if (previous) await rename(output, backup);
    try { await rename(staged, output); }
    catch (error) {
      if (previous) await rename(backup, output);
      throw error;
    }
    if (previous) console.log('Previous build preserved at ' + path.relative(root, backup));
    return expected.buildId;
  } finally {
    // Remove only this run's unused staging files. Never remove the previous build.
    if (path.dirname(stage) === scratch && path.dirname(staged) === stage)
      await rm(staged, { recursive: true, force: true });
    if (!previous) await rm(stage, { recursive: true, force: true });
  }
}
