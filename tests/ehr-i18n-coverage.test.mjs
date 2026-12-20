import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { translate } from '../ehr/i18n.js';

const directory = new URL('../ehr/', import.meta.url);
const sources = readdirSync(directory).filter(file => file.endsWith('.js') && !file.startsWith('locales-'));
const locales = readdirSync(directory).filter(file => file.startsWith('locales-') && file.endsWith('.js'));
const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
// Text that reads the same in both languages: placeholders, punctuation and abbreviations only.
const languageNeutral = key => !/\p{L}{2,}/u.test(key.replace(/\{\w+\}/g, '')) || /^[A-Z0-9 ·/-]+$/.test(key);

// First literal argument of every helper that passes its text through translation.
function literalKeys(source) {
  // `new Error('…')`: client-side refusals reach the person through showError, which translates them.
  const call = /\b(?:t|addButton|openDialog|heading|feedback|new Error)\(\s*(["'])((?:\\.|(?!\1).)*?)\1\s*[,)]/g;
  const unescape = text => text.replace(/\\u\{?([0-9a-fA-F]{4,6})\}?|\\(.)/g, (match, hex, character) => hex ? String.fromCodePoint(parseInt(hex, 16)) : character);
  return [...source.matchAll(call)].map(match => unescape(match[2]));
}

test('every literal UI string in the EHR has an Estonian translation', async () => {
  // A locale entry whose Estonian equals the English ("Demo", "{volume} mL") is a deliberate translation.
  const defined = new Set((await Promise.all(locales.map(file => import(new URL(file, directory))))).flatMap(module => Object.keys(module.default)));
  const missing = [];
  for (const file of sources) {
    for (const key of literalKeys(readFileSync(new URL(file, directory), 'utf8'))) {
      if (!languageNeutral(key) && translate('et', key) === key && !defined.has(key)) missing.push(`${file}: ${key}`);
    }
  }
  assert.deepEqual([...new Set(missing)], [], 'Add these strings to an ehr/locales-*.js file');
});

// Server refusals reach the person as the error message, so their literal text needs Estonian too.
test('every literal server error message has an Estonian translation', () => {
  const server = new URL('../server/', import.meta.url);
  const missing = [];
  for (const file of readdirSync(server).filter(name => /^ehr-.*\.mjs$/.test(name))) {
    for (const match of readFileSync(new URL(file, server), 'utf8').matchAll(/\bfail\(\d+,\s*(["'])((?:\\.|(?!\1).)*?)\1/g)) {
      const key = match[2].replace(/\\(.)/g, '$1');
      if (!languageNeutral(key) && translate('et', key) === key) missing.push(`${file}: ${key}`);
    }
  }
  assert.deepEqual([...new Set(missing)], [], 'Add these messages to an ehr/locales-*.js file');
});

// The audit log and change history name each saved change by its action ("service.recode" → "service recode").
test('every literal audit action the server saves has an Estonian record text', async () => {
  const defined = new Set((await Promise.all(locales.map(file => import(new URL(file, directory))))).flatMap(module => Object.keys(module.default)));
  // These audit actions are assembled dynamically along the surgical and pathology pathways.
  const simulated = [
    'bloodOrder check', 'bloodOrder clear-hold', 'bloodOrder crossmatch', 'bloodOrder hold-unit',
    'bloodOrder issue', 'bloodOrder reaction', 'bloodOrder release', 'bloodOrder start',
    'care-transition complete', 'dose given', 'homeMedication held', 'homeMedication resumed',
    'operation approve', 'operation assess', 'operation checklist', 'operation complete',
    'operation complete-anaesthesia', 'operation confirm', 'operation counts', 'operation drug',
    'operation event', 'operation form', 'operation note', 'operation plan',
    'operation prepare', 'operation sample', 'operation specimen-transfer', 'operation specimens',
    'pathology accession', 'pathology gross', 'pathology stain', 'specialty created',
    'specialty updated', 'weightKg updated',
  ];
  const server = new URL('../server/', import.meta.url), missing = simulated.filter(action => !defined.has(action));
  for (const file of readdirSync(server).filter(name => /^ehr-.*\.mjs$/.test(name))) {
    for (const [, action] of readFileSync(new URL(file, server), 'utf8').matchAll(/\bchange\('([\w-]+(?:\.[\w-]*[\w])+)'/g)) {
      if (!defined.has(action.replaceAll('.', ' '))) missing.push(`${file}: ${action}`);
    }
  }
  assert.deepEqual([...new Set(missing)], [], 'Add these actions to ehr/locales-records.js');
});

test('EHR translations are non-empty and keep every placeholder', async () => {
  for (const file of locales) {
    const { default: entries } = await import(new URL(file, directory));
    for (const [key, value] of Object.entries(entries)) {
      assert.equal(typeof value, 'string', `${file}: ${key}`);
      assert.ok(value.trim(), `${file}: “${key}” has an empty translation`);
      assert.deepEqual(placeholders(value), placeholders(key), `${file}: “${key}” must keep its placeholders`);
      // A "?" inside a word means an edit lost non-ASCII letters (õ, ä, ö, ü, ², ⁹, –) on the way to the file.
      assert.doesNotMatch(`${key} ${value}`, /\p{L}\?+\p{L}|\d\?\d/u, `${file}: “${key}” has a "?" where a letter or symbol was lost`);
    }
  }
});

test('the coverage scan finds translated and untranslated literals', () => {
  assert.deepEqual(literalKeys(`t("Patient chart"); heading('Medications', 'x'); openDialog(\`dynamic\`); t(name); feedback('It\\'s saved.'); t('Wait\\u2026')`), ['Patient chart', 'Medications', "It's saved.", 'Wait…']);
  assert.ok(languageNeutral('{medicine} {time}: {status}'));
  assert.ok(languageNeutral('CRP'));
  assert.ok(!languageNeutral('Save'));
});
