// Browser servers can be killed before their shutdown hooks run. The parent
// owns the temporary site's schema and files, including across server restarts.
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { identifier, postgresUrl, schemaFor } from '../server/ehr-postgres.mjs';

// Deliberately fictional identifier for isolated coding exercises.
export const testFinding = { conceptId: '000001', label: 'Training finding', et: 'Õppeleid', hierarchy: 'Finding' };
export async function writeTestFinding(directory) {
  await writeFile(path.join(directory, 'ehis-snomed.json'), JSON.stringify([testFinding]), { flag: 'wx' });
}

const sites = new Map();
export async function createTestSite(prefix) {
  const connectionString = postgresUrl();
  const directory = await mkdtemp(prefix);
  sites.set(directory, connectionString);
  return directory;
}

export async function removeTestSite(directory) {
  const connectionString = sites.get(directory);
  if (!connectionString || path.dirname(await realpath(directory)) !== await realpath(tmpdir())) {
    throw Error('Expected a temporary EHIS test site.');
  }
  const schema = schemaFor(path.join(directory, 'ehr'));
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query('DROP SCHEMA IF EXISTS ' + identifier(schema) + ' CASCADE');
  } finally { await client.end(); }
  sites.delete(directory);
  await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
