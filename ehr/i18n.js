import teamwork from './locales-teamwork.js';
import { detectLanguage, normalizeLanguage, rememberLanguage, localeFor, savedLanguage } from './language.js';
export { LANGUAGES } from './language.js';
import app from './locales-app.js';
import workspaces from './locales-workspaces.js';
import records from './locales-records.js';
import errors from './locales-errors.js';
import documents from './locales-documents.js';
import tasks from './locales-tasks.js';
import medicines from './locales-medicines.js';
import navigation from './locales-navigation.js';
import accessLog from './locales-access-log.js';
import diagnoses from './locales-diagnoses.js';
import referrals from './locales-referrals.js';
import ai from './locales-ai.js';
import labResults from './locales-lab-results.js';
import adt from './locales-adt.js';
import discharge from './locales-discharge.js';
import outpatient from './locales-outpatient.js';
import radiology from './locales-radiology.js';
import emergency from './locales-emergency.js';
import orIcu from './locales-or-icu.js';
import nursing from './locales-nursing.js';
import patientCase from './locales-patient-case.js';
import scores from './locales-scores.js';
import specialties from './locales-specialties.js';
import admin from './locales-admin.js';
import billing from './locales-billing.js';
import interop from './locales-interop.js';
import orders from './locales-orders.js';
import infectionOncology from './locales-infection-oncology.js';
import medicationChart from './locales-medication-chart.js';
import security from './locales-security.js';
import ops from './locales-ops.js';
import studyScheduling from './locales-study-scheduling.js';
import richText from './locales-rich-text.js';
import portal from './locales-portal.js';
import clinicalWorkflow from './locales-clinical-workflow.js';
import nephrology from './locales-nephrology.js';

export const commandTranslations = {
  'help': 'abi',
  'report incident': 'teata juhtumist',
  'show patient overview': 'näita patsiendi ülevaadet',
  'show events': 'näita sündmusi',
  'show previous visits': 'näita varasemaid visiite',
  'show liver results': 'näita maksaanalüüse',
  'show liver results over the last year': 'näita viimase aasta maksaanalüüse',
  'show renal results': 'näita neeruanalüüse',
  'show medications': 'näita ravimeid',
  'show clinical notes': 'näita arsti sissekandeid',
  'show nursing notes': 'näita õendusmärkmeid',
  'show documentation': 'näita dokumentatsiooni',
  'show documents': 'näita dokumente',
  'show physiotherapy notes': 'näita füsioteraapiakandeid',
  'show consultation notes': 'näita konsultatsioonikandeid',
  'show changes since yesterday': 'näita muutusi võrreldes eilsega',
  'show radiology': 'näita radioloogiauuringuid',
  'compare with previous admission': 'võrdle eelmise haiglaraviga',
  'stop comparison': 'lõpeta võrdlus',
  'order liver panel tomorrow morning': 'telli maksapaneel homme hommikul',
  'order liver panel': 'telli maksapaneel',
  'order renal panel now': 'telli neerupaneel kohe',
  'order renal panel tomorrow morning': 'telli neerupaneel homme hommikul',
  'order full blood count': 'telli hemogramm',
  'order full blood count now': 'telli hemogramm kohe',
  'order CRP': 'telli CRP',
  'order CRP now': 'telli CRP kohe',
  'prescribe paracetamol': 'määra paratsetamool',
};

const catalogue = Object.freeze({ ...ai, ...teamwork, ...nursing, ...specialties, ...admin, ...billing, ...interop, ...medicationChart, ...security, ...medicines, ...tasks, ...records, ...errors, ...workspaces, ...app, ...documents, ...navigation, ...accessLog, ...diagnoses, ...referrals, ...labResults, ...adt, ...discharge, ...outpatient, ...radiology, ...emergency, ...orIcu, ...patientCase, ...scores, ...orders, ...infectionOncology, ...ops, ...studyScheduling, ...richText, ...portal, ...clinicalWorkflow, ...nephrology, ...commandTranslations });
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const templatesOf = source => Object.entries(source).filter(([key]) => /\{\w+\}/.test(key)).map(([key, value]) => {
  const names = [...key.matchAll(/\{(\w+)\}/g)].map(match => match[1]);
  // {number} and {score} are one token with a digit ("Bed 14", "Ward 4B"), so "Bed plan" or "Score name must…" do not match "Bed {number}" or "Score {score}".
  const pattern = key.split(/(\{\w+\})/).map(part => ['{number}', '{score}'].includes(part) ? '(\\S*\\d\\S*?)' : /^\{\w+\}$/.test(part) ? '(.+?)' : escapeRegex(part)).join('');
  const prefix = key.slice(0, key.search(/\{\w+\}/));
  return { prefix, expression: new RegExp('^' + pattern + '$', 'u'), names, value, literal: key.replace(/\{\w+\}/g, '').length };
}).sort((a, b) => b.literal - a.literal); // the most specific template wins over generic ones such as "{question}: {answer}"
const catalogues = { et: catalogue };
const templates = { et: templatesOf(catalogue) };
let language = globalThis.document ? detectLanguage() : 'en';

export const getLanguage = () => language;
export const localeTag = () => localeFor(language);
// The organisation's default language applies until the person chooses one; 'browser' follows browser preferences.
export function applyDefaultLanguage(setting) {
  if (!globalThis.document || savedLanguage()) return language;
  language = setting === 'en' || setting === 'et' ? setting : detectLanguage();
  return language;
}
export function setLanguage(value) {
  language = globalThis.document ? rememberLanguage(value) : normalizeLanguage(value);
  if (globalThis.document) document.documentElement.lang = language;
  return language;
}
// SIM17: renders a document in its own language (an English summary from the Estonian interface); synchronous only.
export function inLanguage(code, render) {
  const saved = language;
  language = normalizeLanguage(code || language);
  try { return render(); } finally { language = saved; }
}

export function translate(selected, key, variables = {}) {
  const text = String(key ?? '');
  let translated = text;
  const code = normalizeLanguage(selected), catalogue = catalogues[code];
  if (catalogue) {
    if (own(catalogue, text)) translated = catalogue[text];
    else {
      const template = templates[code].find(item => text.startsWith(item.prefix) && item.expression.test(text));
      if (template) {
        const values = text.match(template.expression).slice(1);
        translated = template.value.replace(/\{(\w+)\}/g, (match, name) => {
          const value = values[template.names.indexOf(name)];
          return own(catalogue, value) ? catalogue[value] : value;
        });
      }
    }
  }
  return translated.replace(/\{(\w+)\}/g, (match, name) => own(variables, name) ? String(variables[name]) : match);
}
export const t = (key, variables) => translate(language, key, variables);
// For the English UI, look up control names quoted in the Estonian workflow guide.
export function englishControlLabels() {
  const labels = new Map();
  for (const [en, et] of Object.entries(catalogue)) {
    if (en === et || en.length > 80 || en.includes('{')) continue;
    if (!labels.has(et)) labels.set(et, en);
  }
  // Shared Estonian terms can mean different things in narrative text and navigation.
  for (const key of ['Chart', 'Summary', 'New entry', 'Documentation', 'Lab results', 'New lab order',
    'Patient list', 'Care tasks', 'Worklist', 'Administration', 'Settings', 'Scores', 'Admit', 'Discharge']) {
    labels.set(translate('et', key), key);
  }
  return labels;
}

const englishMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "04 Dec 2026" (server-made titles) in the reader's date format: "4. dets 2026".
const recordDate = (day, month, year, selected) => new Intl.DateTimeFormat(localeFor(selected), { timeZone: 'Europe/Tallinn', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(Date.UTC(Number(year), month, Number(day), 10)));
const doseAmount = /^(.*\S) (\d+(?:\.\d+)? ?(?:mg|g|mcg|mL|L|IU|units|mmol|%)(?:\/\S+)?)$/;

// Only call for catalog labels or the fictional source records, never user-authored clinical text.
export function recordText(value, selected = language) {
  // Callers may pass it straight to Array#map, whose second argument is an index, not a language.
  if (typeof selected !== 'string') selected = language;
  const text = String(value ?? '');
  if (normalizeLanguage(selected) === 'en') return text;
  const catalogue = catalogues[normalizeLanguage(selected)] || {};
  const dailyNote = text.match(/^(Clinical|Nursing|Physiotherapy|Consultation) note · (\d{2}) ([A-Za-z]{3}) (\d{4})$/);
  if (dailyNote && englishMonths.includes(dailyNote[3])) return translate(selected, dailyNote[1] + ' note · {date}', { date: recordDate(dailyNote[2], englishMonths.indexOf(dailyNote[3]), dailyNote[4], selected) });
  const date = text.match(/^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/);
  if (date && englishMonths.includes(date[2])) return recordDate(date[1], englishMonths.indexOf(date[2]), date[3], selected);
  const isoDate = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDate) return recordDate(isoDate[3], Number(isoDate[2]) - 1, isoDate[1], selected);
  if (text.includes(' · ') && !own(catalogue, text)) return text.split(' · ').map(part => recordText(part, selected)).join(' · ');
  // Keep the staff-entered bed name verbatim, even when it is a translatable word.
  if (text.startsWith('Temporary bed ') && !own(catalogue, text)) return translate(selected, 'Temporary bed {name}', { name: text.slice('Temporary bed '.length) });
  // SIM12 1W11: an allergy reaction with its severity, "Anaphylaxis (Severe)" (model findAllergy).
  const severity = text.match(/^(.+) \((Mild|Moderate|Severe)\)$/);
  if (severity && !own(catalogues[normalizeLanguage(selected)], text)) return `${recordText(severity[1], selected)} (${translate(selected, severity[2]).toLocaleLowerCase()})`;
  if (/^(?:Prescribed|Stopped): /.test(text)) {
    const [action, ...name] = text.split(': ');
    return translate(selected, action + ': {medicine}', { medicine: recordText(name.join(': '), selected) });
  }
  const breathRate = text.match(/^(\d+(?:\.\d+)?) breaths\/min$/);
  if (breathRate) return translate(selected, '{rate} breaths/min', { rate: recordText(breathRate[1], selected) });
  // Numbers such as "2.5 mg", "38.4 °C" or "3.6" take a decimal comma.
  if (/^-?\d+\.\d+(?: ?[^\s\d.][^\s.]*)?$/.test(text)) return text.replace('.', ',');
  // "1,000 mL": an English thousands comma would read as a decimal comma.
  if (/^\d{1,3}(?:,\d{3})+(?: ?[^\s\d.,][^\s.,]*)?$/.test(text)) return text.replaceAll(',', '');
  // SIM13 1R9/4F9: a syringe "Nitroglycerin 50 mg in 50 mL" reads "Nitroglütseriin 50 mg / 50 mL", without the English "in".
  const strength = !own(catalogue, text) && text.match(/^(.*?\d+(?:\.\d+)? (?:mg|g|mcg|IU|mmol)) in (\d+ mL)$/);
  if (strength) return `${recordText(strength[1], selected)} / ${strength[2]}`;
  if (!own(catalogue, text)) {
    // "Dexamethasone 4 mg": the medicine name and the amount, each in the reader's language.
    const dose = text.match(doseAmount);
    if (dose) return `${recordText(dose[1], selected)} ${recordText(dose[2], selected)}`;
    // "Anaphylaxis (severe)": both parts must be catalogue text, so a typed phrase is never translated word by word.
    const qualified = text.match(/^([^()]+) \(([^()]+)\)$/);
    const term = part => own(catalogue, part) ? catalogue[part] : own(catalogue, part[0].toUpperCase() + part.slice(1)) ? catalogue[part[0].toUpperCase() + part.slice(1)].toLocaleLowerCase(localeFor(selected)) : null;
    if (qualified && term(qualified[1]) && term(qualified[2])) return `${term(qualified[1])} (${term(qualified[2])})`;
  }
  return translate(selected, text);
}

export function translateCommand(input) {
  if (typeof input !== 'string' || input.length > 300) return input;
  const normalized = input.toLocaleLowerCase('et-EE').replace(/[.!?]+$/, '').replace(/\s+/g, ' ').trim();
  const match = Object.entries(commandTranslations).find(([, text]) => text.toLocaleLowerCase('et-EE') === normalized);
  if (match) return match[0];
  let view = normalized.match(/^näita (maksaanalüüse|neeruanalüüse|analüüsitulemusi)(?: viimase (24 tunni|7 päeva|30 päeva|aasta)(?: jooksul)?)?$/u);
  const rangeFirst = normalized.match(/^näita viimase (24 tunni|7 päeva|30 päeva|aasta) (maksaanalüüse|neeruanalüüse|analüüsitulemusi)$/u);
  if (!view && rangeFirst) view = [rangeFirst[0], rangeFirst[2], rangeFirst[1]];
  if (view) {
    const group = { maksaanalüüse: 'liver results', neeruanalüüse: 'renal results', analüüsitulemusi: 'laboratory results' }[view[1]];
    const range = { '24 tunni': '24 hours', '7 päeva': '7 days', '30 päeva': '30 days', aasta: 'year' }[view[2]];
    return `show ${group}${range ? ' over the last ' + range : ''}`;
  }
  // Match the entire request so negations and extra tests cannot turn into unintended orders.
  const order = normalized.match(/^(?:palun )?telli (maksapaneel|neerupaneel|hemogramm|crp|veresuhkur|kapillaarne glükoos)(?: (kohe|täna|homme|homme hommikul))?(?: (kiiresti|tavakorras))?$/u);
  if (order) {
    const panel = { maksapaneel: 'liver panel', neerupaneel: 'renal panel', hemogramm: 'full blood count', crp: 'CRP', veresuhkur: 'CBG', 'kapillaarne glükoos': 'CBG' }[order[1]];
    return `order ${panel} ${order[2]?.startsWith('homme') ? 'tomorrow morning' : 'now'}${order[3] === 'kiiresti' ? ' urgent' : ''}`;
  }
  return input;
}
