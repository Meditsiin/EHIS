// Only Node opens the snapshot. Shared browser validation code starts with
// empty indexes and remembers individual selections.
const server = import.meta.url.startsWith('file:');
const data = server ? await (await import('../server/ehr-catalogues.mjs')).readCatalogues() : null;
// Browsers learn the active source from the workspace before rendering pickers.
export let sample = server && !data;
export function selectCatalogueSource(isSample) {
  if (!server && typeof isSample === 'boolean') sample = isSample;
}
export const labDomains = data?.labDomains || {};
export const tariffLinks = data ? (await import('../server/ehr-tariff-links.mjs')).buildTariffLinks(data) : new Map();
const empty = { rows: [] };
export const { rhk10: rhk, ncsp, rfk, atc, elhr, catalogues: other, tariffs, exams, products } =
  data ?? (sample ? (await import('./catalogue-samples.js')).default : {
    rhk10: empty, ncsp: empty, rfk: empty, atc: empty, elhr: empty, catalogues: [], tariffs: [], exams: [], products: [],
  });
