import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('software and cryptography inventories identify the current application release', () => {
  const { name, version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  for (const file of ['sbom.cdx.json', 'cbom.json']) {
    const inventory = JSON.parse(readFileSync(new URL('../docs/' + file, import.meta.url), 'utf8'));
    const component = inventory.metadata.component;
    assert.equal(component.name.toLowerCase(), name, file);
    assert.equal(component.version, version, file);
    assert.ok(inventory.components.length > 0);
  }
});

test('the software inventory includes every locked package, including optional dependencies', () => {
  const { packages } = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const bom = JSON.parse(readFileSync(new URL('../docs/sbom.cdx.json', import.meta.url), 'utf8'));
  const expected = new Set();
  for (const [path, pkg] of Object.entries(packages)) {
    if (!path || pkg.link) continue;
    const name = pkg.name ?? path.split('node_modules/').at(-1);
    expected.add(`${name}@${pkg.version}`);
  }
  const actual = new Set(bom.components.map(pkg => `${pkg.group ? pkg.group + '/' : ''}${pkg.name}@${pkg.version}`));
  assert.deepEqual(actual, expected, 'Run npm run sbom and commit docs/sbom.cdx.json');
});
