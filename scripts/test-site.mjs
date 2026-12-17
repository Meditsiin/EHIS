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

// Each site's schema is marked and locked by a connection held until removal. A killed
// run loses its lock, so the next site removes the leftover. Unmarked schemas are never touched.
const marker = 'EHIS browser test site';
const lock = (client, name, kind = 'pg_advisory_lock') => client.query(`SELECT ${kind}(hashtext('ehis_test_site'),hashtext($1)) AS ok`, [name]);
const sites = new Map();
export async function createTestSite(prefix) {
  const directory = await mkdtemp(prefix);
  const schema = schemaFor(path.join(directory, 'ehr'));
  const client = new pg.Client({ connectionString: postgresUrl() });
  await client.connect();
  try {
    for (const { name } of (await client.query("SELECT nspname AS name FROM pg_namespace WHERE obj_description(oid,'pg_namespace')=$1", [marker])).rows) {
      if (!(await lock(client, name, 'pg_try_advisory_lock')).rows[0].ok) continue;
      await client.query('DROP SCHEMA IF EXISTS ' + identifier(name) + ' CASCADE');
      await lock(client, name, 'pg_advisory_unlock');
    }
    await lock(client, schema);
    await client.query('CREATE SCHEMA IF NOT EXISTS ' + identifier(schema));
    await client.query(`COMMENT ON SCHEMA ${identifier(schema)} IS '${marker}'`);
  } catch (error) { await client.end(); throw error; }
  sites.set(directory, client);
  return directory;
}

export async function removeTestSite(directory) {
  const client = sites.get(directory);
  if (!client || path.dirname(await realpath(directory)) !== await realpath(tmpdir())) {
    throw Error('Expected a temporary EHIS test site.');
  }
  await client.query('DROP SCHEMA IF EXISTS ' + identifier(schemaFor(path.join(directory, 'ehr'))) + ' CASCADE');
  await client.end();
  sites.delete(directory);
  await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
