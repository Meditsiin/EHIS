import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import path from 'node:path';

// Cache the source bytes so parsing, validation and changes to the importer
// still take effect on every build. Never cache the registry's HTML form.
export function sourceCache(directory, revision, refresh = false) {
  const pending = new Map();
  let hits = 0;
  async function get(url, load, rolling = false) {
    const key = createHash('sha256').update(JSON.stringify([url, rolling ? revision : null])).digest('hex');
    const file = path.join(directory, key + '.gz');
    if (!rolling || !refresh) {
      try {
        const bytes = gunzipSync(await readFile(file));
        hits++;
        return bytes;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    const bytes = await load();
    pending.set(file, gzipSync(bytes));
    return bytes;
  }

  // Commit only after the combined data has passed validation.
  async function save() {
    await mkdir(directory, { recursive: true });
    for (const [file, bytes] of pending) {
      const temp = file + '.' + process.pid + '.tmp';
      await writeFile(temp, bytes, { mode: 0o600 });
      await rename(temp, file);
    }
    console.log('Catalogue sources:', hits, 'cached,', pending.size, 'downloaded.');
  }
  return { get, save };
}
