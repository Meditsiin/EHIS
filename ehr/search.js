export const foldSearch = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

const wildcard = word => new RegExp(word.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.'), 'iu');

// Every word must match a value; wildcards match a whole value, plain words any part.
export function textMatches(values, query, locale = 'en') {
  const words = String(query || '').trim().toLocaleLowerCase(locale).split(/\s+/).filter(Boolean);
  const terms = values.filter(value => value !== null && value !== undefined).map(value => String(value).toLocaleLowerCase(locale));
  return words.every(word => /[*?]/.test(word) ? terms.some(term => new RegExp(`^(?:${wildcard(word).source})$`, 'iu').test(term)) : terms.some(term => term.includes(word)));
}
