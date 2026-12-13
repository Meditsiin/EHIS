import { readFileSync } from 'node:fs';
import { englishControlLabels, recordText, translate } from '../ehr/i18n.js';
import { readWorkflows } from './ehr-workflows.mjs';
import { allows } from '../ehr/permissions.js';
import { canOrderServices } from '../ehr/orders.js';
import { canRefer, referralSpecialties } from '../ehr/referrals.js';
import { canBook, visitTypes } from '../ehr/outpatient.js';
import { writableTypes } from '../ehr/chat-actions.js';
import { builtInScores, scoreCatalogue } from '../ehr/scores.js';
import { isAdmin } from '../ehr/care-teams.js';
import { canScore } from './ehr-patient-case.mjs';

// Look up help locally. No provider tools, user-selected paths, source text or live form values.
const manual = readFileSync(new URL('../docs/kasutusjuhend.md', import.meta.url), 'utf8');
const fold = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('analyys', 'analuus');
// Match common inflections by prefix in the Estonian manual and in both sets of labels.
const common = new Set(['kuida', 'patsi', 'soovi', 'tahan', 'where', 'which', 'what', 'this', 'that', 'with', 'from', 'patie']);
const terms = text => new Set((fold(text).match(/[a-z]{4,}|\blab\b/g) || []).map(word => word.slice(0, 5)).filter(word => !common.has(word)));
const matches = (words, query) => [...query].filter(word => words.has(word)).length;
const scoreWords = text => ' ' + fold(text.normalize('NFKC')).replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
const aliases = {
  Ambulatoorsed: 'outpatient ambulatory telephone phone virtual referral follow-up blood tests labs lab appointment discharge booking vereanalüüs telefonivisiit kaugvisiit ambulatoorne',
  Skoorid: 'scores scales calculator Child Pugh',
  Dokumenteerimine: 'documentation note entry draft kanne kande',
  Haiguslugu: 'chart dialysis intensive care',
  Ravimid: 'medications prescriptions labs lab tests imaging results trends',
  Osakond: 'ward calendar tasks schedule',
};
const chapters = manual.split(/(?=^## )/m).filter(part => part.startsWith('## ') && !part.startsWith('## Administraatorile')).map(text => {
  const title = text.split('\n')[0], key = title.slice(3).split(/[,\s]/)[0];
  return { text: text.trim(), title: terms(title + ' ' + (aliases[key] || '')), words: terms(text) };
});

// Index only literal titles and translated control labels on simple, single-line dialog definitions.
// Dynamic dialogs are deliberately skipped. A label is a hint, never proof of a path or permission.
const views = ['app', 'adt', 'beds', 'care-transitions-view', 'diagnoses', 'discharge', 'emergency', 'infection-oncology-view',
  'lab-results', 'medication-view', 'nursing-view', 'orders-view', 'outpatient', 'patient-case-view', 'radiology', 'referrals',
  'specialties-view', 'study-scheduling', 'teamwork-view'];
const forms = [];
for (const view of views) {
  const source = readFileSync(new URL(`../ehr/${view}.js`, import.meta.url), 'utf8');
  for (const [, title, body] of source.matchAll(/\bopenDialog\(['"]([^'"\r\n]{1,70})['"], (.*)\);/g)) {
    const labels = new Set();
    for (const [, label] of body.matchAll(/\b(?:(?:t|field)\(|footer\(['"][\w-]+['"], )['"]([^'"\r\n{}<>]{2,64})['"]/g)) {
      if (translate('et', label) !== label) labels.add(label);
    }
    const et = translate('et', title);
    if (labels.size && et !== title) forms.push({ title, et, labels: [...labels], headings: [terms(title), terms(et)] });
  }
}

// Index the same complete procedures that Help renders. Prefer specific task terms to
// incidental words in a step, and keep whole instructions together (including exceptions).
const controls = englishControlLabels();
const ignored = new Set('kuidas kust kuhu millal mida teha edasi pean saab saan patsient patsiendi patsiendile patsienti patsiendil patsiendiga user patient patients this that their which how what when after with from should does have need about where next and the can for new uus uue uut add create without want please aga kui voi sellega'.split(' '));
function taskTerms(text) {
  const words = fold(text)
    .replace(/\b(?:register (?:a )?(?:new )?patient|(?:add|create) (?:a )?patient(?=[?.! ]*$)|lisa\w* patsient(?:i)?(?=[?.! ]*$)|new patient|personal code|isikukoodita|(?:uus|uut|uue|uusi|registreeri\w*) patsien\w*)\b/g, 'newpatient')
    .replace(/\b(?:new|create|define|uus|uue|uut|luua) (?:a )?(scores?|skoor\w*)\b/g, 'define $1')
    .replace(/\b(?:new|create|uus|uue|uut|luua) (?:a )?(role|roll\w*)\b/g, 'roleeditor $1')
    .replace(/\b(?:new|add|write|uus|uue|uut|lisa\w*) (?:an? )?(entry|note|kanne|kande)\b/g, 'newentry kanne')
    .replace(/\b(?:discharge (?:a |the |this )?patient|(?:patsien\w* )?valja kirjutada|kirjuta\w* (?:patsien\w* )?valja)\b/g, 'endstay')
    .replace(/\b(?:diagnosis|diagnoos(?:i|id|e)?)\b/g, 'icddiagnosis')
    .replace(/\b(?:suri|sureb|surnud|surnuks|surm|surma|dies|died|deceased|passed away)\b/g, 'death')
    .replace(/\b(?:labs?|laboratory|blood tests?|bloodwork|(?:vere)?analuus(?:i|e|id|ide|idena)?)\b/g, 'labor')
    .replace(/\b(?:order|request|telli\w*) (?:a )?labor\b/g, 'laborder labor')
    .replace(/\b(?:kanne|kande\w*|kannet\w*|sissekann\w*|entries|entry|notes?)\b/g, 'kanne')
    .replace(/\b(?:ambulatoor\w*|outpatient)\b/g, 'outpatient')
    .replace(/\b(?:lisa\w*|telli\w*|saata|saadan|koosta\w*|sisesta\w*|markida|order|send|document|book|record)\b/g, ' ')
    .match(/[a-z0-9]{3,}|\b(?:ed|ai|kt|pd)\b/g) || [];
  return new Set(words.filter(word => !ignored.has(word)).map(word => word.slice(0, word.startsWith('trans') ? 7 : 5)));
}
const frequency = new Map();
const procedures = readWorkflows().map(({ heading, steps, keywords }) => {
  const names = [...steps.matchAll(/\*\*([^*\n]+)\*\*/g)].flatMap(match => match[1].split(' → '));
  const labels = Object.fromEntries(names.filter(name => controls.has(name)).map(name => [name, controls.get(name)]));
  const tags = taskTerms(heading + ' ' + keywords), title = taskTerms(heading);
  for (const tag of tags) frequency.set(tag, (frequency.get(tag) || 0) + 1);
  return { heading, steps, labels, tags, title, body: taskTerms(steps + ' ' + Object.values(labels).join(' ')) };
});

function findProcedures(request, previous, view, language) {
  const query = taskTerms(request), prior = taskTerms(previous), location = taskTerms(view || '');
  const ranked = [];
  for (const item of procedures) {
    let score = 0;
    for (const word of query) {
      if (item.tags.has(word)) score += 2 + Math.log(procedures.length / frequency.get(word)) + (item.title.has(word) ? 1 : 0);
      else if (item.body.has(word)) score += 1;
    }
    // A follow-up can be terse. The current question always wins over a prior topic.
    const carry = matches(item.tags, prior);
    if (score < 2 && (!carry || query.size > 2)) continue;
    score += Math.min(carry, 3) * (query.size ? 0.7 : 2) + Math.min(matches(item.tags, location), 1) * 0.3;
    ranked.push({ item, score });
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked.filter(row => row.score >= ranked[0].score * 0.5).slice(0, 4)
    .map(({ item }) => ({ heading: item.heading, steps: item.steps, labels: language === 'en' ? item.labels : undefined }));
}

// Only suppress chart evidence for clear software instructions. Clinical and direct action requests
// retain their usual evidence and validated proposals, including after a how-to exchange.
const instructions = /\b(?:kuidas|kust?|how (?:do i|can i|to|do we|can we|should i)|where (?:do i|can i|is|are))\b/;
const operation = /\b(?:telli|planeeri|broneeri|registreer|dokumenteer|maarata|maaran|kinnita|lopeta|taida|suuna|prindi|kirjuta|valjasta|alusta|saata|saadan|lisad|lisan|luua|loon|lubada|avada|avan|leian|leida|muuta|muudan|sisesta|salvesta|vorreld|tuhista|marki|vormista|register|write |submit|complete|print|change|confirm|approve|discharge|transfer|sign |admit|assign|start |request |send |review |order\b|plan |book\b|schedul|enter|add |create |configure |enable |report |record |document |open |find |save |edit |cancel|click|navigate|see |view )/;
const deathWorkflow = /\b(?:suri|sureb|surm\w*|surnu\w*|deceased|death|dies|died|passed away)\b/;
function workflowQuestion(current, previous, hasProcedure) {
  if (/\b(?:diagnose|treat|manage symptoms|dosing|dose should|ravida|annust|diagnoosida|what caused|millesse suri)\b/.test(current)) return false;
  if (deathWorkflow.test(current) && /\b(?:mida (?:nuud )?teha|mis (?:nuud )?edasi|kuidas|mida (?:ma )?(?:pean|tegema)|kuhu|vormista|what (?:do|should|to|happens|now|next)|how (?:to|do|can)|workflow|steps)\b/.test(current)
      && !/\b(?:miks|why|cause of death was|what caused|how did|kuidas (?:ta |patsient )?suri|enneta|prevent|treat|ravida)\b/.test(current)) return true;
  if (/\b(?:should|recommend|interpret|based on|which tests|why|changed|trend in|kas peaks|peaksin|millis|miks|muutun|soovita|tolgenda|pohjal)/.test(current)) return false;
  if (hasProcedure && /^(?:what next|and then|what about|mis edasi|ja edasi|aga |ja kuidas|kust leian|kust saan|kuhu marki|kuhu sisesta)/.test(current)
    && (instructions.test(previous) || deathWorkflow.test(previous))) return true;
  if (hasProcedure && /\b(?:workflow|toovoog|sammud|step by step|kuidas .*kanne teha|where (?:do|can|is)|kuhu (?:ma )?(?:sisesta|marki|kirjuta))/.test(current)) return true;
  return instructions.test(current) && operation.test(current)
    || instructions.test(previous) && operation.test(previous) && /^(?:tapselt|jah\b|ma (?:tahan|soovin)|ilma |yes\b|exactly|i want|without )/.test(current)
      && /\b(?:planeeri|telli|broneeri|plan |order |book |schedul|ilma ajata|without a time)/.test(current);
}

export function chatGuide(user, language, request, conversation, view, scoreConfig) {
  const previous = conversation.at(-1)?.question || '';
  const candidates = findProcedures(request, previous, view, language);
  const workflow = workflowQuestion(fold(request), fold(previous), candidates.length);
  const workflows = workflow ? candidates : [];
  const query = terms(request), context = terms(previous + ' ' + view);
  const topic = scoreWords(request + ' ' + previous);
  const namedScores = builtInScores.filter(item => topic.includes(scoreWords(item.short)));
  if (namedScores.length) query.add('score');
  const rank = ({ title, words }) => 6 * matches(title, query) + 2 * matches(words, query) + matches(title, context);
  const ranked = chapters.map(chapter => ({ text: chapter.text, score: rank(chapter) })).sort((a, b) => b.score - a.score);
  const relevant = ranked[0].score >= 6 ? ranked[0].text : '';
  const manualSections = workflow && workflows.length ? ranked.filter(item => item.score >= 6).slice(0, 2)
    : workflow ? ranked.filter(item => item.score > 0).slice(0, 4)
      : ranked.filter(item => item.score >= 6 || item.text.startsWith('## Dokumenteerimine')).slice(0, 3);
  const guide = manualSections.map(item => item.text).join('\n\n');
  const label = key => recordText(key, language);
  const dialogs = forms.filter(form => form.headings.some(words => words.size >= 2 && matches(words, query) === words.size)
    || relevant.includes('**' + form.et + '**')).slice(0, 5)
    .map(form => ({ title: label(form.title), controls: form.labels.map(label) }));
  const ui = {
    dialogs, writableDocuments: writableTypes(user).map(item => label(item.label)),
    canRegister: allows(user, 'register'), canAdmitAndRecordDeath: allows(user, 'admit'),
    canWriteSummary: allows(user, 'writeSummary'), canBookTransport: allows(user, 'bookTransport'), administrator: isAdmin(user),
    canOrderLabs: allows(user, 'orderLab'), canUseOrderCatalogue: canOrderServices(user),
    canSendReferral: canRefer(user), canBookAppointments: canBook(user),
    outpatientSpecialties: referralSpecialties.map(item => label(item.label)), appointmentTypes: visitTypes.map(label),
  };
  if (namedScores.length || /\b(?:scores?|scales?|skoor|skaala|pugh|calculator)/.test(topic)) {
    const config = scoreConfig(), disabled = new Set(config.disabled), custom = new Set(config.custom?.map(item => item.id));
    ui.scores = {
      canRecord: canScore(user), canConfigure: isAdmin(user),
      chartPath: ['Chart', 'Summary', 'More', 'Scores', 'Find a score', 'Save to chart'].map(label),
      settingsPath: ['Administration', 'Settings', 'Scores and scales'].map(label),
      editor: ['Add a score', 'Score name', 'Short name', 'Items, one per line', 'Bands, one per line', 'Advanced editor · formulas and chart data', 'Edit', 'Duplicate', 'Save draft', 'Test score', 'Publish score'].map(label),
      availability: ['Enabled', 'Save enabled scores'].map(label),
      catalogue: scoreCatalogue(config).map(item => ({
        name: label(item.label), short: item.short, enabled: !disabled.has(item.id), custom: custom.has(item.id),
        fields: namedScores.some(base => base.id === item.id) || topic.includes(scoreWords(item.short)) ? item.items.map(field => label(field.label) + (field.unit ? ' (' + field.unit + ')' : '')) : undefined,
      })),
    };
  }
  return { workflow, guide, workflows, ui };
}
