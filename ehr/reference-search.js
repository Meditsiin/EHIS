// Build each index on first use, outside patient records and workspace snapshots.
export const foldTerm = text => String(text).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const indexes = new WeakMap();
export function searchRows(rows, query, limit = 20, accept = () => true) {
  const phrase = foldTerm(query).trim(), words = phrase.split(/\s+/);
  if (!phrase) return rows.filter(accept).slice(0, limit);
  if (!indexes.has(rows)) indexes.set(rows, rows.map(([code, ...names]) =>
    foldTerm([code, code.replaceAll('.', ''), ...names, ''].join('\n'))));
  const index = indexes.get(rows);
  const buckets = [[], [], [], [], []];
  for (let i = 0; i < rows.length; i++) {
    const text = index[i];
    if (!words.every(word => text.includes(word)) || !accept(rows[i])) continue;
    const rank = text.startsWith(phrase + '\n') || text.startsWith(rows[i][0].toLowerCase() + '\n' + phrase + '\n') ? 0
      : text.startsWith(phrase) ? 1 : text.includes('\n' + phrase + '\n') ? 2 : text.includes('\n' + phrase) ? 3 : 4;
    if (buckets[rank].length < limit) buckets[rank].push(rows[i]);
  }
  return buckets.flat().slice(0, limit);
}
