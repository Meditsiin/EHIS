import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import path from 'node:path';

export function sourceFilename(url, revision) {
  return createHash('sha256').update(JSON.stringify([url, revision])).digest('hex') + '.gz';
}

export async function readRegistryArchive(digest, directories) {
  for (const dir of directories) {
    let input;
    try {
      input = await readFile(path.join(dir, 'ravimiregister.b64'), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    const archive = Buffer.from(input, 'base64');
    if (!archive.length || createHash('sha256').update(archive).digest('hex') !== digest)
      throw Error('Check the contents of ravimiregister.b64 and the SHA-256 supplied after --render-start.');
    return archive;
  }
  throw Error('Missing ravimiregister.b64. Add it under Environment → Secret Files on the Render web service.');
}

// Cache the source bytes so parsing, validation and changes to the importer
// still take effect on every build. Never cache the registry's HTML form.
export function sourceCache(directory, revision, refresh = false) {
  const pending = new Map();
  let hits = 0;
  async function get(url, load, rolling = false) {
    const file = path.join(directory, sourceFilename(url, rolling ? revision : null));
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
