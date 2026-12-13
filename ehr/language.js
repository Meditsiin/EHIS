const STORAGE_KEY = 'ehis.language';

export const LANGUAGES = Object.freeze([
  Object.freeze({ code: 'en', label: 'English', flag: '🇬🇧' }),
  Object.freeze({ code: 'et', label: 'Eesti', flag: '🇪🇪' }),
]);
const known = code => LANGUAGES.some(item => item.code === code);

export function normalizeLanguage(language) {
  const base = String(language || '').toLowerCase().split(/[-_]/)[0];
  return known(base) ? base : 'en';
}

export function localeFor(language) {
  return normalizeLanguage(language) === 'et' ? 'et-EE' : 'en-GB';
}

// The language the person chose in this browser, or null when they have not chosen one.
export function savedLanguage() {
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
    return known(saved) ? saved : null;
  } catch {
    // Browser privacy settings can disable storage; language selection still works.
    return null;
  }
}

export function detectLanguage() {
  const saved = savedLanguage();
  if (saved) return saved;
  const browserLanguages = globalThis.navigator?.languages?.length
    ? globalThis.navigator.languages
    : [globalThis.navigator?.language];
  for (const language of browserLanguages) {
    const base = String(language || '').toLowerCase().split(/[-_]/)[0];
    if (known(base)) return base;
  }
  return 'en';
}

export function rememberLanguage(language) {
  const selected = normalizeLanguage(language);
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, selected);
  } catch {
    // Persistence is optional; the interface can keep the current selection.
  }
  return selected;
}
