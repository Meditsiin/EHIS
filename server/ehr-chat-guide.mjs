import { readFileSync } from 'node:fs';
import { englishControlLabels, recordText, translate } from '../ehr/i18n.js';
import { readWorkflows } from './ehr-workflows.mjs';
import { allows } from '../ehr/permissions.js';
import { canOrderServices, orderCatalogue, formFields } from '../ehr/orders.js';
import { workspaceGuide, formReferences } from './ehr-chat-reference.mjs';
import { canOrderImaging, imagingRegions } from '../ehr/radiology.js';
import { alliedReferralIds, canRefer, refersAllied, referralSpecialties } from '../ehr/referrals.js';
import { canBook, visitTypes } from '../ehr/outpatient.js';
import { writableTypes } from '../ehr/chat-actions.js';
import { builtInScores, scoreCatalogue } from '../ehr/scores.js';
import { canManageCare, isAdmin } from '../ehr/care-teams.js';
import { recordsScores } from './ehr-patient-case.mjs';

// Look up help locally. No provider tools, user-selected paths, source text or live form values.
const manual = readFileSync(new URL('../docs/kasutusjuhend.md', import.meta.url), 'utf8');
const fold = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('’', "'").replaceAll('analyys', 'analuus');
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

// Index literal translated controls in the installed clinical modules. No source,
// interpolated strings, live DOM text or form contents are returned to the model.
const views = ['app', 'adt', 'beds', 'care-transitions-view', 'diagnoses', 'discharge', 'emergency', 'infection-oncology-view',
  'lab-results', 'medication-view', 'nursing-view', 'orders-view', 'outpatient', 'patient-case-view', 'radiology', 'referrals',
  'specialties-view', 'study-scheduling', 'teamwork-view', 'forms', 'billing-view', 'chemotherapy-view', 'interop-view',
  'or-icu-view', 'note-access-view', 'profile-view', 'coverage-view'];
const forms = [];
for (const view of views) {
  const source = readFileSync(new URL(`../ehr/${view}.js`, import.meta.url), 'utf8');
  for (const block of source.split(/\bopenDialog\(/).slice(1)) {
    const literal = block.match(/^['"]([^'"\r\n]{1,70})['"],\s*/);
    if (!literal) continue;
    const title = literal[1], body = block.slice(literal[0].length, 16000).match(/^([\s\S]*?)\);[ \t]*}?[ \t]*$/m)?.[1];
    if (!body) continue;
    const labels = new Set();
    for (const [, label] of body.matchAll(/\b(?:(?:t|field|addButton)\(|(?:footer|select|input)\(['"][\w-]+['"], )['"]([^'"\r\n{}<>]{2,64})['"]/g)) {
      if (translate('et', label) !== label) labels.add(label);
    }
    const et = translate('et', title);
    if (labels.size && et !== title) forms.push({ title, et, labels: [...labels].slice(0, 24), headings: [terms(title), terms(et)] });
  }
}

// Index the same complete procedures that Help renders. Prefer specific task terms to
// incidental words in a step, and keep whole instructions together (including exceptions).
const controls = englishControlLabels();
for (const key of ['Merge into {name}', 'Add this case to {name}']) controls.set(translate('et', key), key);
// Only correct exact, emphasized UI labels in instructions. Leave free text and chart answers alone.
export function workflowLabels(message, language) {
  return message.replace(/\*\*([^*\n]+)\*\*/g, (_, path) => '**' + path.trim().split(/\s*→\s*/).map(key =>
    language === 'et' ? translate('et', key) : controls.get(key) || key).join(' → ') + '**');
}
const ignored = new Set('kuidas kust kuhu millal mida teha edasi pean saab saan patsient patsiendi patsiendile patsienti patsiendil patsiendiga user patient patients this that their which how what when after with from should does have need about where next and the can for new uus uue uut add create without want please aga kui voi sellega seda oma mina already before just could would then there some also only all get any'.split(' '));
function taskTerms(text) {
  const words = fold(text)
    .replace(/\b(?:care teams?|ravimeeskon\w*|meeskonnaliik\w*)\b/g, 'careteam')
    .replace(/\b(?:ligipaas\w*|juurdepaas\w*)\b/g, 'access')
    // Drop request verbs before stemming so "näita" cannot match "näitajad".
    .replace(/\b(?:naita|naidake|show|tell me)\b/g, ' ')
    .replace(/\b(?:walk me through|guide me through|how do i get to|show me how|juhenda|samm[ -]sammult|screen|sidebar|dialog)\b/g, ' ')
    .replace(/\b(?:move|change|reschedule) (?:a |an |the |my )?(?:booking|appointment)\b/g, 'reschedule appointment')
    .replace(/\bregister (?:an? )?(?:unknown|temporary) patient\b/g, 'newpatient register unknown')
    .replace(/\b(?:unknown (?:person|patient)|temporary (?:case|identity|patient))\b/g, 'unknown temporary')
    .replace(/\b(?:two (?:charts|records) for the same (?:person|patient)|same (?:patient|person) twice)\b/g, 'duplicate merge')
    .replace(/\b(?:transfer|move) (?:a |the |this )?patient(?=[?.! ]*$)/g, 'transfer ward handover')
    .replace(/\b(?:merg(?:e[ds]?|ing)|unmerg\w*|uhenda\w*|liit(?:ma|mine|a)|liida\w*)\b/g, 'merge')
    .replace(/\b(?:x[ \u2010-\u2015-]?rays?|radiographs?|rontgen\w*|rtg|xr)\b/g, 'xray')
    .replace(/\b(?:(?:kopsu|rindkere)(?:rontgen\w*|pil[dt]\w*)|(?:kopsu|rindkere|chest)[ -]?xray|xray (?:of (?:the )?chest|rindkerest))\b/g, 'cxr')
    .replace(/\b(?:chest pain|rindkerevalu\w*)\b/g, 'thoracicpain')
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
    .match(/[a-z0-9]{3,}|\b(?:ed|ai|kt|ct|mr|pd)\b/g) || [];
  return new Set(words.filter(word => !ignored.has(word)).map(word => word.slice(0, word.startsWith('trans') ? 7 : 5)));
}
// A named task can outweigh several generic matches, such as "free slot" and
// "waiting list" in a question about a specific procedure. Tags stay in the local index.
function taskTopics(text) {
  const topics = new Set();
  const access = /\b(?:access|ligipaas\w*|juurdepaas\w*|ei nae|can(?:not|'t) see)\b/.test(text);
  const duty = /\b(?:hand over|duty handover|isbar|valve\w* (?:ule|edasi)\w*|oovalve\w*)\b/.test(text);
  if (duty) topics.add('duty');
  const one = /\b(?:one (?:patient|chart)|uhele)\b/.test(text);
  const excludeTeam = /\b(?:without (?:adding|joining)|ilma ravimeeskon\w*)\b/.test(text);
  const team = /\b(?:care teams?|ravimeeskon\w*|meeskonnaliik\w*|team membership)\b/.test(text);
  const group = /\b(?:patients|patsientidele|patsiente|patsientide|osakond\w*|wards|teams?|meeskon\w*)\b/.test(text);
  const resident = /\bresiden\w*\b/.test(text) && /\b(?:add|see|lisa\w*|nae\w*|ligi)\b/.test(text);
  if (!excludeTeam && (team || !one && !duty && group && (access || resident))) topics.add('care-team');
  if (access && /\b(?:own records|patient portal|patsiendiportaal\w*)\b/.test(text)) topics.add('portal');
  else if (access && (one || /\b(?:temporary|ajutis\w*|ajutine|until|expires?|hours?|days?|tahtaj\w*|tunni\w*|paeva\w*|grant|give|anda|annan|who has access)\b/.test(text))) topics.add('grant');
  if (/\b(?:imaging|radiolog\w*|piltdiagnostik\w*|ct|kt|mri|mrt)\b/.test(text) && /\b(?:urgent|emergency|kiire\w*|erakorralin\w*)\b/.test(text)) topics.add('urgent-imaging');
  if (/\b(?:colonoscopy|gastroscopy|koloskoop\w*|gastroskoop\w*)\b/.test(text)) topics.add('endoscopy');
  if (/\b(?:transfer|move|uleviimi\w*|viia)\b/.test(text) && /\b(?:(?:different|another|other) hospital|teise haigla\w*)\b/.test(text)) topics.add('provider-transfer');
  if (/\b(?:bed|voodi\w*)\b/.test(text) && /\b(?:change|switch|vaheta\w*|muuta|muudan)\b/.test(text)) topics.add('bed');
  return topics;
}

const frequency = new Map();
const procedures = readWorkflows().map(({ heading, steps, keywords }) => {
  const names = [...steps.matchAll(/\*\*([^*\n]+)\*\*/g)].flatMap(match => match[1].split(' → '));
  const labels = Object.fromEntries(names.filter(name => controls.has(name)).map(name => [name, controls.get(name)]));
  const topics = [...keywords.matchAll(/#([a-z-]+)/g)].map(match => match[1]);
  const tags = taskTerms(heading + ' ' + keywords.replace(/#[a-z-]+/g, '')), title = taskTerms(heading);
  for (const tag of tags) frequency.set(tag, (frequency.get(tag) || 0) + 1);
  return { heading, steps, labels, tags, title, topics, body: taskTerms(steps + ' ' + Object.values(labels).join(' ')) };
});

function findProcedures(request, previous, view) {
  const query = taskTerms(request), prior = taskTerms(previous), location = taskTerms(view || '');
  const ranked = [], followUp = continuation.test(fold(request));
  const topics = taskTopics(fold((followUp ? previous + ' ' : '') + request));
  if (followUp && prior.has('merge')) topics.add(/\b(?:temporary|unknown|ajutis\w*|tundmat\w*)\b/.test(fold(previous)) ? 'identify' : 'merge');
  for (const item of procedures) {
    let score = 0;
    for (const word of query) {
      if (item.tags.has(word)) score += 2 + Math.log(procedures.length / frequency.get(word)) + (item.title.has(word) ? 1 : 0);
      else if (item.body.has(word)) score += 1;
    }
    const focused = item.topics.some(topic => topics.has(topic));
    if (focused) score += 24;
    // A follow-up can be terse. The current question always wins over a prior topic.
    const carry = matches(item.tags, prior);
    if (score < 2 && (!carry || query.size > 2 && !followUp)) continue;
    if (carry && followUp) score += 4;
    score += Math.min(carry, 3) * (query.size ? 0.7 : 2) + Math.min(matches(item.tags, location), 1) * 0.3;
    ranked.push({ item, score, focused });
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked.filter(row => row.focused || row.score >= ranked[0].score * (ranked[0].focused ? 0.8 : 0.5)).slice(0, 4)
    .map(({ item }) => item);
}

const procedureText = (item, language) => ({ heading: item.heading, steps: item.steps, labels: language === 'en' ? item.labels : undefined });

// The only provider-selectable references are public, installed handbook topics.
// The numbers index this in-memory list and are never interpreted as queries or paths.
export const handbookTopics = procedures.map((item, index) => [index + 1, item.heading]);
export function selectedProcedures(ids, language) {
  if (!Array.isArray(ids) || ids.length > 3 || !ids.every(id => Number.isInteger(id) && id > 0 && id <= procedures.length)) return [];
  return [...new Set(ids)].map(id => procedureText(procedures[id - 1], language));
}

// Only suppress chart evidence for clear software instructions. Clinical and direct action requests
// retain their usual evidence and validated proposals, including after a how-to exchange.
const instructions = /\b(?:kuidas|kust?|how (?:do i|can i|to|do we|can we|should i|can (?:a |an )?(?:nurse|doctor|resident|administrator))|where (?:do i|can i|is|are|to))\b/;
const operation = /\b(?:telli|planeeri|broneeri|registreer|dokumenteer|maarata|maaran|kinnita|lopeta|taida|suuna|prindi|kirjuta|valjasta|alusta|saata|saadan|lisad|lisan|luua|loon|lubada|avada|avan|leian|leida|muuta|muudan|sisesta|salvesta|vorreld|tuhista|marki|vormista|register|write |submit|complete|print|change|confirm|approve|discharge|transfer|sign |admit|assign|start |request |send |review |order\b|plan |book\b|schedul|enter|add |create |configure |enable |report |record |document |open |find |save |edit |cancel|click|navigate|see |view )/;
const deathWorkflow = /\b(?:suri|sureb|surm\w*|surnu\w*|deceased|death|dies|died|passed away)\b/;
function identityTask(text) {
  if (/\b(?:unmerge|merge|merging|topeltkirj\w*|duplikaatkirj\w*|possible duplicates?|same (?:patient|person) twice|two (?:charts|records) for the same (?:person|patient))\b/.test(text)) return true;
  if (/\b(?:duplicate (?:patients?|charts?|records?|identities)|as (?:a )?duplicate|identify (?:an? |the |this )?(?:unknown |temporary )?patient)\b/.test(text)) return true;
  return /\b(?:patients?|records?|charts?|identity|patsien\w*|haiguslu\w*|kirje\w*)\b/.test(text)
    && /\b(?:combine|link|consolidate|join|uhenda\w*|liit\w*|liida\w*|tuvasta\w*|duplikaat\w*)\b/.test(text);
}
const continuation = /^(?:kas (?:see|ta) (?:aegub|loppeb|kehtib)|does (?:it|that) expire|koigile|koiki|(?:ainult )?uhele|only one|kui kaua(?:ks)?(?=[?.! ]*$| (?:see|saab|kehtib))|for all|all of|just one|how long(?=[?.! ]*$| (?:does|can|will|is))|and (?:then|now|if|what|where)|what (?:next|now|if|about|happens)|which (?:one|record)|who (?:can|does)|i (?:can'?t|cannot|don'?t) (?:see|find)|it (?:won't|says|is disabled)|mis (?:edasi|nuud|siis)|ja (?:edasi|kuidas)|aga|kumb|kes saab|ma ei (?:nae|leia))\b/;
function workflowQuestion(current, previous, hasProcedure) {
  if (/\b(?:diagnose|treat|manage symptoms|dosing|dose should|ravida|annust|diagnoosida|what caused|millesse suri)\b/.test(current)) return false;
  if (identityTask(current)) return true;
  if (instructions.test(current) && /\b(?:move|reschedule|rename|reopen|reverse|undo|restore|correct|reassign|switch|locate|get to|screen|page|sidebar|dialog|dropdown|picker|tab|section|vaade|vaates|lehel|kulgriba|paranda\w*|taasta\w*|tuhista\w*)\b/.test(current)) return true;
  if (hasProcedure && /\b(?:walk me through|guide me through|show me how|juhenda|samm[ -]sammult)\b/.test(current)
      && !/\b(?:interpret|assess|evaluate|manage|tolgenda\w*)\b/.test(current)) return true;
  if (/\b(?:mida (?:ma |sa )?(?:siin|selles vaates) (?:teha saan|saan teha|teha saad|saad teha)|what can i do (?:on this page|on this screen))\b/.test(current)) return true;
  if (/\b(?:what (?:can i do|actions are available) (?:here|in this view)|what can you do|my permissions|what permissions|why is .* (?:missing|hidden|disabled)|mida (?:ma |sa )?(?:saan|saad) (?:siin |selles vaates )?teha|minu oigused|mis oigused|miks .*nupp|kas mul on oigus)\b/.test(current)) return true;
  if (/\b(?:why (?:can't i|can i not)|miks (?:ma )?ei (?:saa|nae))\b/.test(current)
      && (operation.test(current) || /\b(?:button|nupp\w*|view|tab|vaade|vahekaart|permission|access|ligipaas)/.test(current))) return true;
  if (/\b(?:can i|kas (?:ma )?saan)\b.*\b(?:role|permissions?|rolli|oigusi|settings|seadeid|draft|mustand\w*|sign|allkirjasta\w*|export|eksport\w*)\b/.test(current)) return true;
  if (/\b(?:which|what|required|millis\w*|mis)\b.*\b(?:fields?|controls?|buttons?|tabs?|settings?|vorm\w*|vali|valjad\w*|valju|nup\w*|vahekaar\w*|seaded)\b/.test(current)) return true;
  if (/\b(?:what (?:is|are) my (?:available )?models|which (?:ai )?models|millis\w* (?:ai )?mudele\w*|when does the fluid balance day start|millal algab vedelikubilansi)\b/.test(current)) return true;
  if (deathWorkflow.test(current) && /\b(?:mida (?:nuud )?teha|mis (?:nuud )?edasi|kuidas|mida (?:ma )?(?:pean|tegema)|kuhu|vormista|what (?:do|should|to|happens|now|next)|how (?:to|do|can)|workflow|steps)\b/.test(current)
      && !/\b(?:miks|why|cause of death was|what caused|how did|kuidas (?:ta |patsient )?suri|enneta|prevent|treat|ravida)\b/.test(current)) return true;
  if (/\b(?:should|recommend|interpret|based on|which tests|why|changed|trend in|kas peaks|peaksin|millis|miks|muutun|soovita|tolgenda|pohjal)/.test(current)) return false;
  if (hasProcedure && /\b(?:care teams?|ravimeeskon\w*|meeskonnaliik\w*|(?:ligi|juurde)paas\w*|valve uleand\w*|access|resident .*ligi|naeb resident)\b/.test(current)
      && /\b(?:kuidas|kas|kust|kelle|kaua|kauaks|soovin|how|can|where|who (?:can|has|may)|click|expires?)\b/.test(current)) return true;
  if (hasProcedure && instructions.test(current) && /\b(?:arrange|hand over|ule (?:anda|oovalve\w*)|allkirjasta\w*|pdf|set up|declare|export|prescribe|restrict|limit|convert|grant|remove|kusida|viia|tosta|teisalda\w*|korduvbroneering\w*|(?:seda|seda koike) teha)\b/.test(current)) return true;
  if (hasProcedure && /\b(?:can i (?:move|transfer|edit) (?:a |an |this )?(?:note|entry|chart|booking)|kas (?:resident|ode|arst) .*allkirjasta\w*)\b/.test(current)) return true;
  if (hasProcedure && /\b(?:is (?:that|this|it) possible|what do i click|can (?:a |an )?(?:resident|nurse|doctor|student) (?:sign|edit|order|record|submit)|kas (?:resident|ode|arst) (?:saab|tohib))\b/.test(current) && operation.test(current)) return true;
  if (hasProcedure && (continuation.test(current) || /^(?:kust leian|kust saan|kuhu marki|kuhu sisesta)/.test(current))
    && (instructions.test(previous) || deathWorkflow.test(previous) || identityTask(previous) || /walk me through|guide me through|juhenda/.test(previous))) return true;
  if (hasProcedure && /\b(?:workflow|toovoog|sammud|step by step|kuidas .*kanne teha|where (?:do|can|is)|kuhu (?:ma )?(?:sisesta|marki|kirjuta))/.test(current)) return true;
  return instructions.test(current) && (operation.test(current) || /\b(?:fill|access|print|apply|use|switch|change|taita|kasuta\w*|vaheta\w*|form|vorm\w*|vahekaart|button|nupp|menu|menuu|setting\w*|seaded|permission\w*|workflow|toovoog)\b/.test(current))
    || instructions.test(previous) && operation.test(previous) && /^(?:tapselt|jah\b|ma (?:tahan|soovin)|ilma |yes\b|exactly|i want|without )/.test(current)
      && /\b(?:planeeri|telli|broneeri|plan |order |book |schedul|ilma ajata|without a time)/.test(current);
}

// Match the items the order picker opens, including local names and search aliases.
// Only send a few displayed choices. Never include instructions, saved orders or the configuration.
function orderHelp(config, request, ui, label) {
  const query = taskTerms(request);
  if (query.has('cxr')) query.add('xray');
  const regions = new Set(imagingRegions.map(region => region.label));
  const allowed = { imaging: ui.canOrderImaging, laboratory: ui.canOrderLabs, service: ui.canUseOrderCatalogue };
  const found = [];
  for (const item of orderCatalogue({ ...config, nationalStudies: false })) {
    if (!allowed[item.type]) continue;
    // Prefer a complete name to a partial one (Radiograph vs Hip radiograph).
    const names = [item.label, recordText(item.label, 'et')].map(taskTerms);
    const nameScore = Math.max(...names.map(words => {
      const count = matches(words, query);
      return count ? count * 2 + Number(count === words.size) : 0;
    }));
    const aliases = (item.terms || []).filter(term => !regions.has(term));
    const score = nameScore + matches(taskTerms(aliases.join(' ')), query);
    if (score) found.push({ item, score });
  }
  if (!found.length) return;
  found.sort((a, b) => b.score - a.score);
  const choices = found.slice(0, 3).filter(row => row.score === found[0].score);
  const imaging = choices.some(({ item }) => item.type === 'imaging');
  return {
    cataloguePath: ui.canUseOrderCatalogue ? ['Chart', 'New order', 'Search the order catalogue'].map(label) : undefined,
    imagingPath: imaging ? ['Imaging', 'New imaging order', 'Study'].map(label) : undefined,
    bodyRegions: imaging ? imagingRegions.map(region => label(region.label)) : undefined,
    matches: choices.map(({ item }) => ({ type: item.type, name: label(item.label),
      ...(item.type === 'service' ? { fields: formFields(config, item.label, true).slice(0, 16)
        .map(field => ({ name: label(field.label), required: field.required === 'Yes' })) } : {}),
    })),
  };
}

export function chatGuide(user, language, request, conversation, view, scoreConfig, orderConfig, publishedFields, workspace = 'clinician') {
  // Ignore a greeting when ranking instructions, especially follow-ups like “Eia, what next?”.
  // The actual chat request and saved history keep the user's wording.
  const withoutGreeting = text => text.replace(/^Eia[,!:]\s*/iu, '');
  request = withoutGreeting(request);
  // Keep the initiating task across short follow-ups, without carrying an old topic into a new request.
  let index = conversation.length - 1;
  if (continuation.test(fold(request))) {
    while (index > 0 && continuation.test(fold(withoutGreeting(conversation[index].question)))) index--;
  }
  const previous = withoutGreeting(conversation[index]?.question || '');
  const candidates = findProcedures(request, previous, view);
  const workflow = workflowQuestion(fold(request), fold(previous), candidates.length);
  const workflows = workflow ? candidates.map(item => procedureText(item, language)) : [];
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
  const mentioned = new Set(workflows.flatMap(item => [...item.steps.matchAll(/\*\*([^*\n]+)\*\*/g)].flatMap(match => match[1].split(' → '))));
  const foundDialogs = forms.filter(form => form.headings.some(words => words.size >= 2 && matches(words, query) === words.size)
    || relevant.includes('**' + form.et + '**') || mentioned.has(form.et));
  const dialogs = foundDialogs.sort((a, b) => Number(mentioned.has(b.et)) - Number(mentioned.has(a.et)) || b.labels.length - a.labels.length)
    .filter((form, index, list) => list.findIndex(item => item.title === form.title) === index).slice(0, 6)
    .map(form => ({ title: label(form.title), controls: form.labels.map(label) }));
  const ui = {
    dialogs, writableDocuments: writableTypes(user).map(item => label(item.label)),
    canRegister: allows(user, 'register'), canAdmitAndRecordDeath: allows(user, 'admit'),
    canWriteSummary: allows(user, 'writeSummary'), canBookTransport: allows(user, 'bookTransport'), administrator: isAdmin(user),
    canOrderLabs: allows(user, 'orderLab'), canOrderImaging: canOrderImaging(user), canUseOrderCatalogue: canOrderServices(user),
    canSendReferral: canRefer(user) || refersAllied(user), canBookAppointments: canBook(user),
    referralTargets: refersAllied(user) ? referralSpecialties.filter(item => alliedReferralIds.includes(item.id)).map(item => label(item.label) + ' · ' + label('Ward consultation')) : undefined,
    outpatientSpecialties: referralSpecialties.map(item => label(item.label)), appointmentTypes: visitTypes.map(label),
  };
  if (workflow) {
    ui.workspace = workspaceGuide(user, language, workspace, view);
    if (candidates.some(item => item.topics.includes('care-team') || item.topics.includes('grant'))) {
      ui.careAccess = {
        canManageTeams: workspace === 'clinician' && canManageCare(user),
        canGrantTemporaryAccess: workspace === 'clinician' && allows(user, 'grantAccess'),
        teamEditor: ['Patient list', 'Care teams', 'Edit', 'Members', 'Save team'].map(label),
        patientAssignment: ['Patient list', 'Change', 'Teams', 'Individually assigned staff', 'Save care team'].map(label),
      };
    }
    const config = orderConfig?.();
    const words = taskTerms(request);
    const prior = taskTerms(previous);
    const references = formReferences(user, language, publishedFields, config);
    ui.forms = references.map(form => {
      const tags = taskTerms(form.terms);
      const hits = matches(tags, words);
      return { form, score: hits ? hits * 4 + Math.min(matches(tags, prior), 2) : 0 };
    }).filter(row => row.score).sort((a, b) => b.score - a.score).slice(0, 4)
      .map(({ form }) => ({ name: form.name, ...form.data }));
    if (config && (ui.canOrderImaging || ui.canUseOrderCatalogue || ui.canOrderLabs)
        && /\b(?:telli\w*|order|request|book|service|teenus\w*)\b/.test(fold(request))) {
      ui.orderSearch = orderHelp(config, request, ui, label);
    }
  }
  if (namedScores.length || /\b(?:scores?|scales?|skoor|skaala|pugh|calculator)/.test(topic)) {
    const config = scoreConfig(), disabled = new Set(config.disabled), custom = new Set(config.custom?.map(item => item.id));
    ui.scores = {
      canRecord: recordsScores(user), canConfigure: isAdmin(user),
      chartPath: ['Chart', 'More', 'Scores', 'Find a score', 'Save to chart'].map(label),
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
