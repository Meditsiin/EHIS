import { versionedEditor } from './conflict-review.js';
import { bindResultSearch, openSearchPopup, closeSearchPopup, reserveSearchHeight, renderSearchPages } from './search-popup.js';
import { queueSearchPages, cancelSearch } from './catalogue-client.js';
// Encounter diagnoses (ICD-10) and the problem list, shared by the browser and the API.
import { getDemoNow, tallinnDate } from './model.js';
import { findIcd10, icd10Name, rememberDiagnosis } from './icd10.js';
import { t, getLanguage, recordText, localeTag } from './i18n.js';
import { allows } from './permissions.js';
import { addButton, inputValue, h, r, actionMenu, sectionHeader, errorBox, footer } from './views.js';
import { aiEnabled, aiNotice } from './ai.js';
import { guidelinesFor, notificationCandidates, seedConfig as ioSeed } from './infection-oncology.js';
import { noteSuggestions } from './note-suggestions.js';
import { activeEncounter } from './adt.js';

export const diagnosisKinds = ['Main', 'Secondary', 'Complication', 'External cause'];
export const diagnosisCertainties = ['Confirmed', 'Suspected'];
// F14: an emergency department diagnosis is a working diagnosis, so it starts as suspected.
export const defaultCertainty = encounter => encounter?.type === 'Emergency' ? 'Suspected' : 'Confirmed';
// First or repeated (esmane/korduv): repeated when the code was recorded in another case or in the legacy archive.
export const diagnosisOccurrences = ['First', 'Repeated'];
export const diagnosisOccurrence = (record, code, encounterId) => (record.diagnoses || []).some(item => item.code === code && item.encounterId !== encounterId && item.status !== 'Entered in error') || (record.legacyCases || []).some(item => item.diagnoses.includes(code)) ? 'Repeated' : 'First';
// Entered in error removes a diagnosis from the encounter while its history stays.
export const diagnosisStatuses = ['Active', 'Resolved', 'Entered in error'];
// Laterality of a paired organ or limb (S72.0 left or right); no side means not applicable.
export const diagnosisSides = ['Left', 'Right', 'Bilateral'];
export const sideSuffix = item => item?.side ? ` · ${t(item.side)}` : '';
export const canDiagnose = user => allows(user, 'diagnose');

const seed = (id, patientId, code, kind, certainty, onset, status, onProblemList, time, author = 'Andres Mägi') => ({ id, patientId, encounterId: 'current', code, kind, certainty, onset, status, onProblemList, author, time, version: 1 });
// Fixtures for the demo patients' current encounters; saved rows with the same id replace them.
export const seedDiagnoses = [
  seed('dx-maya-gallstones', 'DEMO-2048', 'K80.2', 'Main', 'Confirmed', '2026-09-11', 'Active', true, '2026-12-03T14:30:00+02:00'),
  seed('dx-maya-liver', 'DEMO-2048', 'R74.0', 'Secondary', 'Confirmed', '2026-11-09', 'Active', false, '2026-11-09T09:00:00+02:00'),
  seed('dx-maya-hypertension', 'DEMO-2048', 'I10', 'Secondary', 'Confirmed', null, 'Active', true, '2026-12-02T08:40:00+02:00'),
  seed('dx-maya-penicillin', 'DEMO-2048', 'Z88.0', 'Secondary', 'Confirmed', null, 'Active', true, '2026-12-02T08:40:00+02:00'),
  // The intensive care episode of 17–21 November.
  seed('dx-maya-cholangitis', 'DEMO-2048', 'K83.0', 'Complication', 'Confirmed', '2026-11-17', 'Resolved', false, '2026-11-17T23:45:00+02:00', 'Liis Saar'),
  seed('dx-maya-sepsis', 'DEMO-2048', 'A41.9', 'Complication', 'Confirmed', '2026-11-17', 'Resolved', false, '2026-11-17T23:45:00+02:00', 'Liis Saar'),
  seed('dx-maya-shock', 'DEMO-2048', 'R57.2', 'Complication', 'Confirmed', '2026-11-17', 'Resolved', false, '2026-11-17T23:45:00+02:00', 'Liis Saar'),
  seed('dx-leo-aki', 'DEMO-2051', 'N17.9', 'Main', 'Confirmed', '2026-11-27', 'Active', false, '2026-11-27T10:00:00+02:00'),
  seed('dx-leo-potassium', 'DEMO-2051', 'E87.5', 'Complication', 'Confirmed', '2026-11-27', 'Resolved', false, '2026-11-27T10:00:00+02:00'),
  seed('dx-leo-ramipril', 'DEMO-2051', 'Y52.4', 'External cause', 'Suspected', '2026-11-27', 'Active', false, '2026-11-27T10:00:00+02:00'),
  seed('dx-leo-dizziness', 'DEMO-2051', 'R42', 'Secondary', 'Confirmed', '2026-11-26', 'Resolved', false, '2026-11-27T10:00:00+02:00'),
  seed('dx-leo-hypertension', 'DEMO-2051', 'I10', 'Secondary', 'Confirmed', null, 'Active', true, '2026-11-27T10:00:00+02:00'),
  seed('dx-leo-cholesterol', 'DEMO-2051', 'E78.0', 'Secondary', 'Confirmed', null, 'Active', true, '2026-11-27T10:00:00+02:00'),
  seed('dx-leo-lung', 'DEMO-2051', 'C34.1', 'Secondary', 'Suspected', '2026-11-30', 'Active', false, '2026-11-30T15:00:00+02:00'),
  seed('dx-nora-laboratory', 'DEMO-2062', 'Z01.7', 'Main', 'Confirmed', null, 'Active', false, '2026-12-03T08:00:00+02:00', 'Eleri Raud'),
];
export function mergeDiagnoses(patientId, saved = []) {
  const own = saved.filter(row => row.patientId === patientId);
  return [...seedDiagnoses.filter(item => item.patientId === patientId).map(item => own.find(row => row.id === item.id) || structuredClone(item)), ...own.filter(row => !seedDiagnoses.some(item => item.id === row.id))];
}

const recorded = item => item.status !== 'Entered in error';
// Main first, then secondary, complications and external causes, each in recording order.
export const encounterDiagnoses = (record, encounterId) => (record.diagnoses || []).filter(item => item.encounterId === encounterId && recorded(item))
  .toSorted((a, b) => diagnosisKinds.indexOf(a.kind) - diagnosisKinds.indexOf(b.kind) || Date.parse(a.time) - Date.parse(b.time));
export const mainDiagnosis = (record, encounterId) => encounterDiagnoses(record, encounterId).find(item => item.kind === 'Main') || null;
// Active diagnoses marked for the problem list, across encounters; a code recorded in several encounters appears once, newest first.
export function problemList(record) {
  const active = (record.diagnoses || []).filter(item => item.status === 'Active' && item.onProblemList).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
  return active.filter((item, index) => active.findIndex(other => other.code === item.code) === index);
}

// SIM12 3Ph4: a prescription's indication is chosen from the patient's active diagnoses (code and name) where one fits.
export const indicationChoices = record => [...new Set((record.diagnoses || []).filter(item => item.status === 'Active').map(item => `${item.code} ${name(item.code, item)}`))];

// Reusing a code still creates a reviewed diagnosis in the selected encounter.
export function previousDiagnoses(record, encounterId) {
  const current = new Set(encounterDiagnoses(record, encounterId).map(item => item.code));
  const previous = (record.diagnoses || []).filter(item => item.encounterId !== encounterId && recorded(item) && !current.has(item.code)
    && (!item.patientId || item.patientId === record.patient.id)).toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
  return previous.filter((item, index) => previous.findIndex(other => other.code === item.code) === index);
}

function invalid(message, conflict = false) { const error = new Error(message); if (conflict) error.code = 'conflict'; throw error; }
// Validates a new diagnosis, or a change to `current`, against the encounter's other diagnoses. Returns the values to store.
export function draftDiagnosis(input, record, current = null, catalogue) {
  const encounterId = current ? current.encounterId : input?.encounterId;
  if (!record.encounters.some(item => item.id === encounterId)) invalid('Choose an encounter belonging to this patient.');
  if (current?.code !== input.code && !findIcd10(input.code, catalogue, tallinnDate(getDemoNow()))) invalid('Choose a diagnosis from the ICD-10 list.');
  if (!diagnosisKinds.includes(input.kind)) invalid('Choose the diagnosis type.');
  if (!diagnosisCertainties.includes(input.certainty)) invalid('Choose whether the diagnosis is confirmed or suspected.');
  if (!diagnosisStatuses.slice(0, current ? 3 : 2).includes(input.status)) invalid('Choose a diagnosis status.');
  const onset = input.onset ?? null;
  if (onset !== null && (typeof onset !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(onset) || Number.isNaN(Date.parse(onset + 'T00:00:00Z')) || new Date(onset + 'T00:00:00Z').toISOString().slice(0, 10) !== onset || onset > tallinnDate(getDemoNow()))) invalid('Enter the onset as a date that is not in the future.');
  if (typeof input.onProblemList !== 'boolean') invalid('Choose whether the diagnosis is on the problem list.');
  // Left out, a new diagnosis is checked against earlier cases; a change keeps the recorded value.
  const occurrence = input.occurrence ?? (current ? current.occurrence ?? null : diagnosisOccurrence(record, input.code, encounterId));
  if (occurrence !== null && !diagnosisOccurrences.includes(occurrence)) invalid('Choose whether the diagnosis is first or repeated.');
  const side = input.side === undefined ? current?.side ?? null : input.side;
  if (side !== null && !diagnosisSides.includes(side)) invalid('Choose left, right or bilateral, or leave the side empty.');
  if (input.status !== 'Entered in error') {
    const others = encounterDiagnoses(record, encounterId).filter(item => item.id !== current?.id);
    if (input.kind === 'Main' && others.some(item => item.kind === 'Main')) invalid('This encounter already has a main diagnosis. Change that one to secondary first.', true);
    if (others.some(item => item.code === input.code)) invalid('This diagnosis is already recorded for this encounter.', true);
  }
  return { encounterId, code: input.code, kind: input.kind, certainty: input.certainty, onset, status: input.status, onProblemList: input.onProblemList, occurrence, side, ...portalHold(input, current) };
}
// A doctor may hold a diagnosis or a discharge document back from the patient portal until a date (shown from that day), with a reason.
// Left out, a change keeps the recorded hold; an empty date removes it.
export function portalHold(input, current) {
  const until = input.portalHoldUntil === undefined ? current?.portalHoldUntil ?? null : input.portalHoldUntil || null;
  const reason = input.portalHoldReason === undefined ? current?.portalHoldReason ?? null : input.portalHoldReason;
  if (until === null) return { portalHoldUntil: null, portalHoldReason: null };
  if (typeof until !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(until) || Number.isNaN(Date.parse(until + 'T00:00:00Z')) || new Date(until + 'T00:00:00Z').toISOString().slice(0, 10) !== until
    || (until !== current?.portalHoldUntil && until <= tallinnDate(getDemoNow()))) invalid('Enter a portal hold date after today.');
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 200 || /[\u0000-\u001f\u007f]/.test(reason)) invalid('Give the reason for holding it back from the portal (up to 200 characters).');
  return { portalHoldUntil: until, portalHoldReason: reason.trim() };
}
export const portalHeld = item => Boolean(item?.portalHoldUntil) && item.portalHoldUntil > tallinnDate(getDemoNow());
// The hold editor (date and reason), folded away unless a hold is set; `prefix` names the form's fields (dx-, epi-).
export function portalHoldFields(prefix, values, off = '') {
  const tomorrow = new Date(Date.parse(tallinnDate(getDemoNow()) + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  return `<details class="portal-hold"${values?.portalHoldUntil ? ' open' : ''}><summary>${h(t('Hold back from the patient portal'))}</summary><div class="field-grid">`
    + `<label class="field">${h(t('Show in the portal from'))}<input type="date" id="${prefix}portalHoldUntil" min="${tomorrow}" value="${h(values?.portalHoldUntil || '')}" ${off}/></label>`
    + `<label class="field">${h(t('Reason for holding back'))}<input id="${prefix}portalHoldReason" maxlength="200" autocomplete="off" value="${h(values?.portalHoldReason || '')}" ${off}/></label></div></details>`;
}

// Browser: the Chart's diagnoses block and the add/edit dialog. `bindDiagnoses` receives the app's helpers once.
let app = null;
const name = (code, item) => (typeof item?.name === 'string' ? getLanguage() === 'et' ? item.et : item.name : item?.name?.[getLanguage()]) || icd10Name(code, getLanguage(), app?.state.admin?.config?.diagnosisCodes, tallinnDate(getDemoNow()));
const writer = () => app.state.role === 'clinician' && canDiagnose(app.state.currentUser);
const holdDay = value => new Intl.DateTimeFormat(localeTag(), { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value + 'T00:00:00Z'));
function row(item, record, problem = false) {
  const main = !problem && item.kind === 'Main';
  const metadata = [item.kind, item.certainty, item.occurrence || diagnosisOccurrence(record, item.code, item.encounterId), item.status].map(value => t(value)).join(' · ');
  const flags = [!problem && item.kind !== 'Secondary' && item.kind, item.certainty === 'Suspected' && item.certainty, item.status !== 'Active' && item.status].filter(Boolean);
  return `<button class="encounter-item chart-diagnosis${main ? ' chart-main-diagnosis' : ''}" data-dx-open="${h(item.id)}" title="${h(metadata)}">
    <span class="chart-diagnosis-code">${h(item.code)}</span><span>${h(name(item.code, item))}${h(sideSuffix(item))}${flags.length ? ` <span class="chart-diagnosis-flags">${flags.map(value => h(t(value))).join(' · ')}</span>` : ''}${portalHeld(item) ? ` <span class="chart-diagnosis-flags">${h(t('Held from the portal until {date}', { date: holdDay(item.portalHoldUntil) }))}</span>` : ''}</span>
  </button>`;
}

export function diagnosesBlock() {
  const record = app.record(), encounterId = app.state.encounterId;
  const encounter = record.encounters.find(item => item.id === encounterId);
  const shown = encounter ? encounterDiagnoses(record, encounterId) : [];
  // An admission from the ED shows the visit's diagnoses too (such as the working diagnosis of an alert), so none is hidden.
  const earlier = encounter ? (record.emergency || []).filter(visit => visit.transfer?.admissionId === encounterId && !visit.transfer.cancelledAt).map(visit => visit.encounterId).flatMap(id => encounterDiagnoses(record, id)).filter(item => !shown.some(other => other.code === item.code)) : [];
  const otherProblems = problemList(record).filter(item => !shown.some(other => other.code === item.code));
  const problems = otherProblems.map(item => row(item, record, true)).join('');
  const resolved = shown.filter(item => item.kind !== 'Main' && item.status === 'Resolved');
  const visible = shown.filter(item => !resolved.includes(item));
  const actions = encounter && writer() ? `${addButton('Add diagnosis', `data-dx-new="${h(encounterId)}"`)}${actionMenu(`<button class="text-button" data-dx-suggest="${h(encounterId)}">${h(t('Suggest from note'))}</button>${aiEnabled(app.state) ? `<button class="text-button" data-dx-ai="${h(encounterId)}">${h(t('Suggest missing diagnoses with AI'))}</button>` : ''}`)}` : '';
  const list = items => items.length ? `<div class="encounter-list">${items.map(item => row(item, record)).join('')}</div>` : '';
  const diagnoses = encounter ? sectionHeader('Diagnoses', actions)
    + (shown.length ? list(visible) : `<p class="empty">${h(t('No diagnoses recorded for this encounter.'))}</p>`)
    + (resolved.length ? `<p class="small chart-resolved">${h(t('Resolved'))}: ${resolved.map(item => `<button type="button" class="source-link" data-dx-open="${h(item.id)}">${h(item.code)} ${h(name(item.code, item))}${h(sideSuffix(item))}</button>`).join(', ')}</p>` : '')
    + (earlier.length ? `<p class="small muted">${h(t('From the emergency visit before this admission'))}</p>${list(earlier)}` : '') : '';
  // A new case can take over the problem list as repeated secondary diagnoses.
  const carry = encounter?.status === 'Active' && writer() ? otherProblems : [];
  // Guideline links whose ICD-10 prefixes match a shown diagnosis or problem (Administration → treatment guidelines).
  const guidelines = app.state.infectionOncology?.config.guidelines || ioSeed.guidelines;
  const codes = [...new Set([...shown, ...problemList(record)].map(item => item.code))];
  const links = guidelines.filter(item => codes.some(code => guidelinesFor([item], code).length));
  const guidance = links.length ? `<p class="small io-guidelines dx-guidelines">${h(t('Guidelines'))}: ${links.map(item => `<a href="${h(item.url)}" target="_blank" rel="noopener noreferrer">${h(recordText(item.label))}</a> <span class="muted">(${h(codes.filter(code => guidelinesFor([item], code).length).join(', '))})</span>`).join(' · ')}</p>` : '';
  const notices = writer() ? notificationCandidates([record], app.state.infectionOncology?.rows || []).map(item => `<p class="feedback warning">${h(t('Notifiable diagnosis'))}: ${h(item.code)} <button class="text-button" data-io-notify="${h(record.patient.id + '|' + item.code)}">${h(t('Notify a disease'))}</button></p>`).join('') : '';
  return `${diagnoses}${notices}${guidance}${carry.length ? `<button class="text-button" data-dx-carry="${h(encounterId)}">${app.icon('plus')}${h(t('Carry over the problem list ({count})', { count: carry.length }))}</button>` : ''}${problems || !encounter ? `${sectionHeader('Problem list')}<div class="encounter-list">${problems || `<p class="empty">${h(t('No active problems recorded.'))}</p>`}</div>` : ''}`;
}

const option = (value, selected) => `<option value="${h(value)}" ${value === selected ? 'selected' : ''}>${h(t(value))}</option>`;
const results = rows => rows.map(item => `<button type="button" class="rx-result" data-dx-pick="${h(item.code)}"><strong>${h(item.code)} · ${h(name(item.code, item))}</strong>${item.release ? `<span class="small muted">${r(item.release)}</span>` : ''}</button>`).join('') || `<p class="empty">${h(t('No diagnoses match. Try a code or another word.'))}</p>`;
// Runs once after a diagnosis opened by newDiagnosis(code, then) is saved (e.g. the discharge summary reopens).
let diagnosisSaved = null;
function showDiagnosis(id, encounterId) {
  diagnosisSaved = null;
  const record = app.record(), current = id ? record.diagnoses.find(item => item.id === id) : null;
  if (id && !current) return;
  if (!current && !writer()) return;
  const editable = writer() && current?.status !== 'Entered in error', off = editable ? '' : 'disabled';
  const encounter = record.encounters.find(item => item.id === (current?.encounterId || encounterId));
  const values = current ? { ...current, occurrence: current.occurrence || diagnosisOccurrence(record, current.code, current.encounterId) } : { code: '', kind: mainDiagnosis(record, encounter.id) ? 'Secondary' : 'Main', certainty: defaultCertainty(encounter), status: 'Active', onset: null, onProblemList: false, occurrence: 'First', side: null };
  const previous = !current ? previousDiagnoses(record, encounter.id).filter(item => findIcd10(item.code, app.state.admin?.config?.diagnosisCodes, tallinnDate(getDemoNow()))) : [];
  const reuse = previous.length ? `<details class="dx-previous"><summary>${h(t('Previous diagnoses'))}</summary><p class="small muted">${h(t('Select a previous code, then review it for this encounter. Nothing is saved automatically.'))}</p>${previous.map(item => `<button type="button" class="rx-result" data-dx-reuse="${h(item.id)}"><strong>${h(item.code)} · ${h(name(item.code, item))}</strong><span>${r(record.encounters.find(row => row.id === item.encounterId)?.label || item.encounterId)} · ${h(app.stamp(item.time))} · ${h(t(item.certainty))} · ${h(t(item.status))}</span></button>`).join('')}</details><p id="dx-reused" class="feedback" role="status" hidden></p>` : '';
  const select = (field, label, options) => `<label class="field">${h(t(label))}<span class="select-wrap"><select id="dx-${field}" aria-label="${h(t(label))}" ${off}>${options.map(item => option(item, values[field])).join('')}</select></span></label>`;
  app.openDialog(current ? 'Diagnosis' : 'Add diagnosis', `<form id="dx-form" class="note-form" data-id="${h(current?.id || '')}" data-encounter="${h(encounter.id)}"><p class="small muted">${h(t('Encounter'))}: ${h(recordText(encounter.label))}</p>`
    + `<label class="field">${h(t('Diagnosis'))}<input type="search" id="dx-search" aria-label="${h(t('Diagnosis'))}" aria-expanded="false" aria-controls="dx-results" placeholder="${h(t('ICD-10 code or any word of the name'))}" autocomplete="off" spellcheck="false" value="${values.code ? h(`${values.code} · ${name(values.code)}`) : ''}" ${off}/></label><input type="hidden" id="dx-code" value="${h(values.code)}"/><div id="dx-results" class="rx-results search-popup" popover="manual" hidden aria-label="${h(t('Matching diagnoses'))}"></div>`
    + reuse + `<div class="field-grid">${select('kind', 'Diagnosis type', diagnosisKinds)}${select('certainty', 'Certainty', diagnosisCertainties)}${select('status', 'Status', diagnosisStatuses.slice(0, current ? 3 : 2))}${select('occurrence', 'First or repeated', diagnosisOccurrences)}<label class="field">${h(t('Side (optional)'))}<span class="select-wrap"><select id="dx-side" aria-label="${h(t('Side (optional)'))}" ${off}><option value="">${h(t('Not applicable'))}</option>${diagnosisSides.map(item => option(item, values.side)).join('')}</select></span></label><label class="field">${h(t('Onset (optional)'))}<input type="date" id="dx-onset" aria-label="${h(t('Onset (optional)'))}" max="${tallinnDate(getDemoNow())}" value="${h(values.onset || '')}" ${off}/></label></div>`
    + `<label class="check-row"><input type="checkbox" id="dx-problem" ${values.onProblemList ? 'checked' : ''} ${off}/>${h(t('Show on the problem list'))}</label>` + portalHoldFields('dx-', values, off)
    + (current ? `<p class="small muted">${h(t('Recorded by {author}', { author: current.author }))} · ${app.stamp(current.time)}${current.updatedBy ? ' · ' + h(t('Changed by {author}', { author: current.updatedBy })) : ''}</p>${current.copiedFrom ? `<p class="feedback" data-dx-provenance>${h(t('Reused from {encounter}, recorded by {author} at {time}.', { encounter: recordText(record.encounters.find(item => item.id === current.copiedFrom.encounterId)?.label || current.copiedFrom.encounterId), author: current.copiedFrom.recordedBy, time: app.stamp(current.copiedFrom.recordedAt) }))}</p>` : ''}` : '')
    + `${errorBox('dx-error')}</form>`,
  `${current ? `<button class="secondary-button" data-history="${h(current.id)}">${h(t('Revision history'))}</button>` : ''}${editable ? footer('dx-form', current ? 'Save changes' : 'Add diagnosis') : ''}`, 'Diagnoses');
  if (editable) {
    const form = app.dialog.querySelector('#dx-form');
    if (current) diagnosisEditors.set(form, diagnosisEditor(form, current));
    const search = app.dialog.querySelector('#dx-search'), list = app.dialog.querySelector('#dx-results');
    // Leave previous diagnoses accessible until the user interacts with the search.
    if (!current) search.focus({ preventScroll: true });
    bindResultSearch(search, list, {
      open: () => loadDiagnoses(app.dialog.querySelector('#dx-code').value || search.value),
      cancel: () => cancelSearch(list),
      enterPending: () => { if (!diagnosisMatches.has(list)) list.dataset.enter = 'true'; },
    });
  }
}
function showSuggestions(encounterId, selectedNote = '') {
  const record = app.record(), notes = record.notes.filter(note => note.status !== 'Voided');
  const note = notes.find(item => item.id === selectedNote) || notes.toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
  const entries = note ? noteSuggestions(record, note.id, app.state.admin?.config?.diagnosisCodes, app.state.orderConfig, app.state.currentUser.id) : [];
  app.openDialog('Suggest from note', `<div id="note-suggestions" class="stack" data-encounter="${h(encounterId)}" data-note="${h(note?.id || '')}"><p class="small muted">${h(t('Keyword suggestions (demo). Review the source and clinical context before accepting. No diagnosis or order is saved automatically.'))}</p><label class="field">${h(t('Source note'))}<span class="select-wrap"><select data-searchable id="suggest-note" aria-label="${h(t('Source note'))}">${notes.map(item => `<option value="${h(item.id)}" ${item.id === note?.id ? 'selected' : ''}>${h(recordText(item.title))} · ${h(app.stamp(item.time))}</option>`).join('')}</select></span></label>${note ? `<p class="small">${h(note.body)}</p>` : ''}<label class="field">${h(t('Decision reason (optional)'))}<input id="suggest-reason" maxlength="500"/></label>${entries.map(item => `<article class="encounter-item"><strong>${h(item.code)} · ${h(item.type === 'diagnosis' && getLanguage() === 'et' ? item.et : recordText(item.label))}</strong><p class="small muted">${h(t('Matching phrase: {phrase}', { phrase: item.phrase }))}</p><div class="row wrap"><button class="secondary-button" data-suggestion="${h(item.type + '|' + item.code)}" data-decision="accepted">${h(t('Accept and review'))}</button><button class="secondary-button" data-suggestion="${h(item.type + '|' + item.code)}" data-decision="rejected">${h(t('Reject suggestion'))}</button></div></article>`).join('') || `<p class="empty">${h(t('No keyword suggestions for this note.'))}</p>`}${errorBox('suggest-error')}</div>`, '', 'Diagnoses', showSuggestions);
}
// A new diagnosis of the selected encounter (else the active one) with the code chosen, for review; false when none can be added.
export function newDiagnosis(code, then = null) {
  const record = app.record(), encounterId = record.encounters.some(item => item.id === app.state.encounterId) ? app.state.encounterId : activeEncounter(record)?.id;
  if (!encounterId || !writer()) return false;
  showDiagnosis(null, encounterId);
  diagnosisSaved = then;
  if (code) pick(code);
  return true;
}
// The AI reads the encounter's notes and recorded diagnoses; each suggestion opens the usual diagnosis form for review.
async function showAiSuggestions(encounterId) {
  app.openDialog('Suggest missing diagnoses with AI', `<div id="ai-diagnoses" class="stack" aria-busy="true"><p role="status">${h(t('Reading the encounter…'))}</p></div>`, '', 'Diagnoses');
  const box = app.dialog.querySelector('#ai-diagnoses');
  try {
    const { suggestions } = await app.api('ai/diagnoses', { patientId: app.record().patient.id, encounterId });
    if (!box.isConnected) return;
    box.innerHTML = aiNotice() + (suggestions.map(item => `<article class="encounter-item"><strong>${h(item.code)} · ${h(getLanguage() === 'et' ? item.et || item.name : item.name)}</strong><p class="small muted">${h(t('Evidence: {text}', { text: item.evidence }))}</p><div class="row wrap"><button class="secondary-button" data-dx-ai-pick="${h(item.code)}" data-encounter="${h(encounterId)}">${h(t('Review and add'))}</button></div></article>`).join('') || `<p class="empty">${h(t('The AI found no missing diagnoses for this encounter.'))}</p>`);
  } catch (error) {
    if (box.isConnected) box.innerHTML = `<p class="dialog-error" role="alert">${h(t(error.message))}</p>`;
  } finally { box.removeAttribute('aria-busy'); }
}
function decideSuggestion(target) {
  const box = app.dialog.querySelector('#note-suggestions'), [type, code] = target.dataset.suggestion.split('|'), decision = target.dataset.decision;
  const encounterId = box.dataset.encounter, noteId = box.dataset.note;
  app.saveChange('diagnoses/suggestion-feedback', { patientId: app.record().patient.id, noteId, type, code, decision, reason: app.dialog.querySelector('#suggest-reason').value }, 'Suggestion decision recorded.', { errorId: 'suggest-error', afterSave: () => {
    if (decision === 'rejected') return showSuggestions(encounterId, noteId);
    if (type === 'order') return app.openSuggestedOrder(code);
    showDiagnosis(null, encounterId); pick(code);
  } });
}
const diagnosisMatches = new WeakMap();
function loadDiagnoses(query, selectCode) {
  const list = app.dialog.querySelector('#dx-results'), search = app.dialog.querySelector('#dx-search');
  list.onscroll = null;
  list.textContent = t('Loading…');
  openSearchPopup(search, list);
  delete list.dataset.enter;
  diagnosisMatches.delete(list);
  let append;
  queueSearchPages(list, { kind: 'rhk10', query }, (rows, next) => {
    if (append) {
      diagnosisMatches.get(list).push(...rows);
      append(rows, next);
      return;
    }
    diagnosisMatches.set(list, rows);
    append = renderSearchPages(list, list, rows, results, { next });
    if (selectCode && rows.some(item => item.code === selectCode)) pick(selectCode);
    else if (list.dataset.enter && rows.length) pick(rows[0].code);
    else openSearchPopup(search, list);
  }, () => {
    if (!append) list.replaceChildren();
    list.append(t('Could not load the reference data.'));
    openSearchPopup(search, list);
  }, query && !selectCode ? 140 : 0);
}
function pick(code) {
  const { dialog } = app;
  const list = dialog.querySelector('#dx-results');
  const match = diagnosisMatches.get(list)?.find(item => item.code === code);
  if (match) rememberDiagnosis(match);
  if (!findIcd10(code, app.state.admin?.config?.diagnosisCodes, tallinnDate(getDemoNow()))) return loadDiagnoses(code, code);
  cancelSearch(list);
  dialog.querySelector('#dx-form').style.minHeight = '';
  delete dialog.querySelector('#dx-form').dataset.sourceDiagnosis;
  const provenance = dialog.querySelector('#dx-reused');
  if (provenance) provenance.hidden = true;
  dialog.querySelector('#dx-code').value = code;
  dialog.querySelector('#dx-search').value = `${code} · ${name(code)}`;
  closeSearchPopup(list);
  dialog.querySelector('#dx-occurrence').value = diagnosisOccurrence(app.record(), code, dialog.querySelector('#dx-form').dataset.encounter);
  dialog.querySelector('#dx-kind').focus();
}
const diagnosisEditors = new WeakMap();
function diagnosisInput(dialog) {
  const value = id => inputValue(dialog.querySelector('#dx-' + id));
  return { code: value('code'), kind: value('kind'), certainty: value('certainty'), onset: value('onset') || null, status: value('status'), onProblemList: dialog.querySelector('#dx-problem').checked, occurrence: value('occurrence'), side: value('side') || null, portalHoldUntil: value('portalHoldUntil') || null, portalHoldReason: value('portalHoldReason') || null };
}
function diagnosisEditor(form, current) {
  const panel = document.createElement('section');
  panel.hidden = true;
  form.append(panel);
  const labels = { code: 'Diagnosis', kind: 'Diagnosis type', certainty: 'Certainty', status: 'Status',
    side: 'Side (optional)', onset: 'Onset (optional)', occurrence: 'First or repeated', onProblemList: 'Problem list', portalHoldUntil: 'Show in the portal from', portalHoldReason: 'Reason for holding back' };
  return versionedEditor({
    original: current, panel, labels, read: () => diagnosisInput(form),
    project: item => ({ ...item, side: item.side || null, onset: item.onset || null, portalHoldUntil: item.portalHoldUntil || null, portalHoldReason: item.portalHoldReason || null }),
    canApply: latest => latest.status !== 'Entered in error',
    write(changes) {
      for (const { key, saved } of changes) {
        const field = form.querySelector('#dx-' + (key === 'onProblemList' ? 'problem' : key));
        if (field.type === 'checkbox') field.checked = saved;
        else field.value = saved ?? '';
        if (key === 'code') form.querySelector('#dx-search').value = saved + ' - ' + name(saved);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
    },
    afterReview() {
      form.querySelector('#dx-error').hidden = true;
      app.notify(t('Review the form before saving. Your changes have not been saved.'));
    },
  });
}
function save() {
  const { dialog } = app, form = dialog.querySelector('#dx-form'), record = app.record();
  const editor = diagnosisEditors.get(form);
  if (editor?.pending) return;
  const current = editor?.current ?? null;
  const input = diagnosisInput(dialog);
  // The API applies the same checks; checking here keeps the dialog open with the reason.
  try { draftDiagnosis(current ? input : { ...input, encounterId: form.dataset.encounter }, record, current, app.state.admin?.config?.diagnosisCodes); }
  catch (error) { const notice = dialog.querySelector('#dx-error'); notice.textContent = t(error.message); notice.hidden = false; return; }
  const body = { patientId: record.patient.id, ...input, ...(current ? { expectedVersion: current.version } : { encounterId: form.dataset.encounter, ...(form.dataset.sourceDiagnosis ? { sourceDiagnosisId: form.dataset.sourceDiagnosis } : {}) }) };
  // SIM13 0D22: the toast names the diagnosis and the new values of the changed choices.
  const changes = current && ['code', 'kind', 'certainty', 'status'].filter(key => input[key] !== current[key]).map(key => key === 'code' ? input.code : recordText(input[key]));
  const message = !current ? 'Diagnosis added.' : changes.length ? t('Diagnosis {code} changed: {changes}.', { code: current.code, changes: changes.join(', ') }) : t('Diagnosis {code} changed.', { code: current.code });
  app.saveChange(current ? 'diagnoses/' + encodeURIComponent(current.id) : 'diagnoses', body, message, { method: current ? 'PUT' : 'POST', errorId: 'dx-error', onConflict: editor?.review, afterSave: () => { const then = diagnosisSaved; diagnosisSaved = null; then?.(); } });
}
export function bindDiagnoses(context) {
  app = context;
  const click = event => {
    const target = event.target.closest('[data-dx-open], [data-dx-new], [data-dx-pick], [data-dx-reuse], [data-dx-carry], [data-dx-suggest], [data-suggestion], [data-dx-ai], [data-dx-ai-pick]');
    if (!target) return;
    if (target.dataset.dxAi) return showAiSuggestions(target.dataset.dxAi);
    if (target.dataset.dxAiPick) { showDiagnosis(null, target.dataset.encounter); return pick(target.dataset.dxAiPick); }
    if (target.dataset.dxSuggest) return showSuggestions(target.dataset.dxSuggest);
    if (target.dataset.suggestion) return decideSuggestion(target);
    if (target.dataset.dxReuse) {
      const source = app.record().diagnoses.find(item => item.id === target.dataset.dxReuse);
      if (!source || !writer()) return;
      pick(source.code);
      app.dialog.querySelector('#dx-form').dataset.sourceDiagnosis = source.id;
      app.dialog.querySelector('#dx-certainty').value = source.certainty;
      const provenance = app.dialog.querySelector('#dx-reused');
      provenance.textContent = t('Selected from {encounter}, {time}. Review this diagnosis for the current encounter before saving.', { encounter: recordText(app.record().encounters.find(item => item.id === source.encounterId)?.label || source.encounterId), time: app.stamp(source.time) });
      provenance.hidden = false;
      return;
    }
    if (target.dataset.dxCarry) return app.saveChange('diagnoses/carry-over', { patientId: app.record().patient.id, encounterId: target.dataset.dxCarry }, 'Problem list carried over.');
    if (target.dataset.dxPick) pick(target.dataset.dxPick);
    else showDiagnosis(target.dataset.dxOpen || null, target.dataset.dxNew);
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('input', event => {
    if (event.target.id !== 'dx-search') return;
    app.dialog.querySelector('#dx-code').value = '';
    delete event.target.form.dataset.sourceDiagnosis;
    const provenance = app.dialog.querySelector('#dx-reused');
    if (provenance && !provenance.hidden) {
      reserveSearchHeight(event.target.form);
      provenance.hidden = true;
    }
    loadDiagnoses(event.target.value);
  });
  app.dialog.addEventListener('change', event => { if (event.target.id === 'suggest-note') showSuggestions(app.dialog.querySelector('#note-suggestions').dataset.encounter, event.target.value); });
  app.dialog.addEventListener('submit', event => { if (event.target.id === 'dx-form') { event.preventDefault(); save(); } });
}
