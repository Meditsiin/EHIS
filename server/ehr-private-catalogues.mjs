import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Server-only supplements. An explicit directory also isolates test fixtures.
const locations = process.env.EHR_PRIVATE_CATALOGUE_DIR
  ? [process.env.EHR_PRIVATE_CATALOGUE_DIR]
  : ['/etc/secrets', fileURLToPath(new URL('../.local-data/', import.meta.url))];

export function privateCatalogue(name, directories = locations) {
  for (const dir of directories) {
    try {
      return JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      if (error instanceof SyntaxError) throw Error('Invalid JSON in ' + name);
      throw error;
    }
  }
  return undefined;
}
