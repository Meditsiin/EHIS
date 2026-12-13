import { readFile } from 'node:fs/promises';

export const snapshot = new URL('../.local-data/ehis-catalogues.json', import.meta.url);

export function validateBase(data) {
  const minimum = { rhk10: 37000, ncsp: 8500, rfk: 1600, elhr: 6000 };
  for (const [key, count] of Object.entries(minimum)) {
    if (data[key]?.key !== key || !(data[key].rows?.length >= count)) throw new Error('Incomplete catalogue: ' + key);
  }
  if (!(data.catalogues?.length >= 95 && data.tariffs?.length >= 2500 && data.exams?.length >= 1000))
    throw new Error('Incomplete service or reference catalogues');
}

export function validate(data) {
  validateBase(data);
  if (data.atc?.key !== 'atc' || !(data.atc.rows?.length >= 5800)) throw new Error('Incomplete catalogue: atc');
  if (!(data.products?.length >= 8000)) throw new Error('Incomplete medicine catalogue');
  return data;
}

export function fullCatalogues(mode = process.env.EHR_CATALOGUES || 'sample') {
  if (mode === 'sample') return false;
  if (mode !== 'full') throw new Error('EHR_CATALOGUES must be sample or full');
  return true;
}

export async function readCatalogues(mode) {
  if (!fullCatalogues(mode)) return null;
  return validate(JSON.parse(await readFile(snapshot, 'utf8')));
}
