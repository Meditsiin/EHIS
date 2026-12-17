// AI assistant in the browser: the chart summary and note formatting by document type (server/ehr-ai.mjs).
// Answers are drafts: the person reads, edits and saves them like any other text.
import { t, getLanguage, recordText, localeTag } from './i18n.js';
import { h, icon, richText, sectionHeader, editorToolButton } from './views.js';
import { audioBase64, speechLevel, voiceLevel } from './audio.js';
import { jsonLines } from './ai-stream.js';

let app;
const undoText = new Map();
export const aiEnabled = state => (state?.settings?.aiProvider || 'off') !== 'off';
export const aiNotice = () => `<p class="small muted">${h(t('AI-generated draft. Check it against the record before using it.'))}</p>`;

// Live translation needs the speech model and the browser's recorder and audio analysis.
const canInterpret = () => Boolean(app?.state?.voiceModel && globalThis.MediaRecorder && globalThis.AudioContext && globalThis.navigator?.mediaDevices?.getUserMedia);
export const aiFormatButton = (target, { kind, section } = {}) => {
  if (!aiEnabled(app?.state)) return '';
  const documentAttributes = kind ? `data-ai-kind="${h(kind)}" data-ai-section="${h(section)}"` : '';
  return `<div class="row wrap" data-ai-format-row>${editorToolButton(target, 'sparkle', 'Format with AI', `data-ai-format="${h(target)}" ${documentAttributes}`)}${canInterpret() ? editorToolButton(target, 'translate', 'Live translation', `data-ai-interpret="${h(target)}"`) : ''}<button type="button" class="text-button" id="${h(target)}-ai-undo" data-ai-undo="${h(target)}" hidden>${h(t('Undo AI formatting'))}</button><span class="small muted" role="status" id="${h(target)}-ai-status" data-ai-status></span></div>`;
};
// The document a field is formatted as: a discharge-document section, or the note editor's chosen type. Empty where Format with AI is not offered.
export function aiDocument(target) {
  const button = document.querySelector(`[data-ai-format="${CSS.escape(target.id)}"]`);
  if (!button) return {};
  return button.dataset.aiKind ? { kind: button.dataset.aiKind, section: button.dataset.aiSection } : { kind: app.dialog.querySelector('#note-kind')?.value || 'clinical' };
}

export const confirmRecording = () => window.confirm(t('Has the patient agreed to recording and sending the audio and transcript to the AI service?'));

// A recorded visit becomes part of the record only after the clinician confirms the patient agreed to the recording.
export function offerVisitDraft(target, anchor, draft, onInserted = () => {}) {
  anchor.closest('[data-dictation], .dialog-body')?.querySelector('[data-visit-draft]')?.remove();
  const box = Object.assign(document.createElement('div'), { className: 'visit-draft' });
  box.dataset.visitDraft = '';
  box.innerHTML = `<p>${h(t('A conversation with the patient was recorded. Insert the visit draft only if the patient agreed to the recording.'))}</p><label class="check-row"><input type="checkbox" data-visit-consent/> ${h(t('The patient agreed to the recording'))}</label><div class="row wrap"><button type="button" class="primary-button" data-visit-insert disabled>${h(t('Insert visit draft'))}</button><button type="button" class="secondary-button" data-visit-discard>${h(t('Discard recording'))}</button></div>`;
  const consent = box.querySelector('[data-visit-consent]'), insert = box.querySelector('[data-visit-insert]'), message = text => { if (anchor.matches('[role="status"]')) anchor.textContent = text; };
  consent.addEventListener('change', () => { insert.disabled = !consent.checked; });
  insert.addEventListener('click', () => {
    if (!consent.checked || !target.isConnected || target.disabled || target.readOnly) return;
    target.value = target.value.trim() ? `${target.value.replace(/\s+$/, '')}\n\n${draft}` : draft;
    target.dispatchEvent(new Event('input', { bubbles: true }));
    box.remove();
    message(t('Visit draft inserted. Review the text before saving.'));
    onInserted();
  });
  box.querySelector('[data-visit-discard]').addEventListener('click', () => { box.remove(); message(t('The recording was discarded.')); });
  anchor.after(box);
  message(t('A conversation with the patient was recorded.'));
  consent.focus();
}

// Saved drafts are private to the reader, visit and language. Keep pending generation
// across navigation, but take visible text only from the latest authorized workspace.
const summaries = new Map();
const summaryKey = (userId, patientId, encounterId, language) => JSON.stringify([userId, patientId, encounterId, language]);
export function recheckSummaries(data) {
  for (const [key, entry] of summaries) {
    if (entry.pending) summaries.set(key, { pending: true, refresh: entry.refresh, recheck: true });
    else summaries.delete(key);
  }
  for (const row of data.aiSummaries || []) {
    for (const lang of ['en', 'et']) {
      if (!Object.hasOwn(row, lang)) continue;
      const key = summaryKey(data.currentUser.id, row.patientId, row.encounterId, lang);
      summaries.set(key, { ...row[lang], ...summaries.get(key) });
    }
  }
}
function summaryRequest() {
  const body = { patientId: app.record().patient.id, encounterId: app.state.encounterId && app.state.encounterId !== 'all' ? app.state.encounterId : null, language: getLanguage() };
  return { body, key: summaryKey(app.state.currentUser?.id, body.patientId, body.encounterId, body.language) };
}
// A note save can return just the patient chart. Keep the dated draft on screen
// while checking its counts, including when returning from Documentation.
export function summaryChartChanged(patientId) {
  for (const [key, entry] of summaries) {
    if (JSON.parse(key)[1] !== patientId) continue;
    if (entry.pending) entry.recheck = true;
    else if (entry.text) summaries.set(key, { ...entry, changed: true });
  }
}
export function summaryProbe() {
  const key = app.root.querySelector('#ai-summary')?.dataset.aiKey;
  const current = summaries.get(key);
  if (!current?.text || current.pending || current.checking) return;
  const { body } = summaryRequest();
  return {
    header: encodeURIComponent(JSON.stringify([body.language, body.encounterId, current.version || ''])),
    receive({ version, changes }) {
      if (summaries.get(key) !== current) return;
      if (!changes) {
        summaries.set(key, {});
        updateSummary(key);
        return;
      }
      const box = app.root.querySelector('#ai-summary');
      summaries.set(key, { ...current, changes, version });
      if (box?.dataset.aiKey !== key || JSON.stringify(current.changes) === JSON.stringify(changes)) return;
      box.querySelector('.ai-summary-changes')?.remove();
      box.querySelector('#ai-summary-text')?.insertAdjacentHTML('beforebegin', changeNotice(changes));
    },
  };
}
function changeNotice(changes) {
  if (!changes || !Object.keys(changes).length) return '';
  const groups = [
    ['entries', '1 entry', '{count} entries'], ['labs', '1 lab result', '{count} lab results'],
    ['imaging', '1 imaging report', '{count} imaging reports'], ['diagnoses', '1 diagnosis', '{count} diagnoses'],
    ['medicines', '1 medication change', '{count} medication changes'], ['procedures', '1 procedure', '{count} procedures'],
    ['transfers', '1 transfer', '{count} transfers'], ['status', '1 status change', '{count} status changes'],
  ];
  const items = groups.flatMap(([key, one, many]) => changes[key] ? [t(changes[key] === 1 ? one : many, { count: changes[key] })] : []);
  return `<p class="ai-summary-changes small" role="status"><strong>${h(t('New information'))}</strong> · ${items.map(item => `<span>${h(item)}</span>`).join(', ')}</p>`;
}
function updateSummary(key) {
  const box = app.root.querySelector('#ai-summary');
  if (box?.dataset.aiKey !== key) return false;
  const visible = box.checkVisibility();
  box.outerHTML = aiSummaryBlock();
  return visible;
}
export function summaryText(entry, attribute = 'data-ai-reference') {
  if (!entry.statements?.length) return richText(entry.text);
  const sentences = entry.statements.map(({ text, newParagraph }, index) => {
    const label = t('Sources for sentence {number}', { number: index + 1 });
    const ref = `<button type="button" class="ai-reference" ${attribute}="${index}" title="${h(label)}" aria-label="${h(label)}">${index + 1}</button>`;
    const lastWord = text.search(/\S+$/);
    return (index === 0 ? '' : newParagraph ? '</p><p>' : ' ') + h(text.slice(0, lastWord))
      + `<span class="ai-cited-word">${h(text.slice(lastWord))}${ref}</span>`;
  });
  return `<div class="rich-text"><p>${sentences.join('')}</p></div>`;
}

const sourceFields = { at: 'Time', body: 'Note text', kind: 'Type', t: 'T', n: 'N', m: 'M', name: 'Name', weightKg: 'Weight (kg)' };
function sourceValue(value) {
  if (Array.isArray(value)) return value.map(sourceValue).join(', ');
  if (value && typeof value === 'object') return sourceDetails(value);
  if (typeof value === 'boolean') return h(value ? t('Yes') : t('No'));
  if (typeof value === 'number') return h(value.toLocaleString(localeTag(), { maximumFractionDigits: 10 }));
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && Number.isFinite(Date.parse(value))) {
    return h(new Date(value).toLocaleString(localeTag(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Tallinn' }));
  }
  return h(recordText(String(value ?? '')));
}
function sourceDetails(fields) {
  return `<dl class="source-details">${Object.entries(fields).map(([field, value]) => {
    if (value == null || typeof value === 'object' && !Object.keys(value).length) return '';
    const label = sourceFields[field] || field[0].toUpperCase() + field.slice(1).replace(/[A-Z]/g, c => ' ' + c.toLowerCase());
    return `<dt>${h(recordText(label))}</dt><dd>${sourceValue(value)}</dd>`;
  }).join('')}</dl>`;
}
export function sourceCard(source, interactive = true) {
  const open = !interactive ? '' : source.noteId ? `<button class="text-button" type="button" data-note="${h(source.noteId)}">${h(t('Open note'))}</button>`
    : source.eventId ? `<button class="text-button" type="button" data-care-event="${h(source.eventId)}">${h(t('Open report'))}</button>` : '';
  const content = source.trend ? `<ul class="ai-trend">${source.trend.map(row => {
    const range = row.range.replace(/(in range|high|low)$/, flag => t({ high: 'High', low: 'Low', 'in range': 'Within reference range' }[flag]));
    const reading = `${sourceValue(row.time)} · ${h(row.sign || '')}${sourceValue(row.value)} ${h(source.unit)}`;
    return `<li>${interactive ? `<button type="button" class="text-button" data-source="${h(row.id)}">${reading}</button>` : reading} ${h(range)} ${row.amended ? h(t('Amended')) : ''}</li>`;
  }).join('')}</ul>` : sourceDetails(source.fields);
  return `<section class="ai-evidence"><div class="spread wrap"><h3>${h(recordText(source.label))}</h3>${open}</div>${content}</section>`;
}
function showSources(button) {
  const key = button.closest('[data-ai-key]').dataset.aiKey;
  if (key !== summaryRequest().key) return;
  const entry = summaries.get(key), index = Number(button.dataset.aiReference);
  const statement = entry?.statements?.[index];
  if (!statement) return;
  const cards = statement.sources.map(n => entry.sources[n]).filter(Boolean).map(source => sourceCard(source)).join('');
  app.openDialog(t('Sources for sentence {number}', { number: index + 1 }), `<p class="ai-claim">${h(statement.text)}</p>${cards}`, '', 'AI summary');
}
export function aiSummaryBlock() {
  if (!aiEnabled(app?.state)) return '';
  const { body, key } = summaryRequest();
  // Other visits and older workspaces load on demand without replacing the chart.
  if (!summaries.has(key) || summaries.get(key).changed) {
    const check = { ...summaries.get(key), changed: false, checking: true };
    summaries.set(key, check);
    app.api('ai/summary', { ...body, saved: true }).then(entry => entry.text ? entry : {}, error => error.status === 403 ? {} : { ...check, checking: false, error: error.message })
      .then(entry => { if (summaries.get(key) === check) { summaries.set(key, entry); updateSummary(key); } });
  }
  const entry = summaries.get(key);
  // Once written, Update summary is an icon beside the heading, disabled while the update runs.
  const header = entry.text ? `<div class="panel-header ai-summary-header">
    <h2><button type="button" data-ai-toggle aria-expanded="true" aria-controls="ai-summary-text">${icon('sparkle')}${h(t('AI summary'))}${icon('chevronDown')}</button></h2>
    <div class="row"><span class="small muted" data-ai-written title="${h(t('Written {time} · {model}', { time: app.stamp(entry.createdAt), model: entry.modelName }))}">${app.stamp(entry.createdAt)}</span>
    <button class="icon-button" data-ai-refresh aria-label="${h(t('Update summary'))}" title="${h(t('Update summary'))}" ${entry.pending ? 'disabled' : ''}>${icon('refresh')}</button></div></div>`
    : sectionHeader('AI summary', entry.pending || entry.checking ? '' : `<button class="text-button" data-ai-summary>${h(t('Generate summary'))}</button>`, 'sparkle');
  const status = entry.pending ? `<p class="small muted" role="status">${h(t(entry.refresh ? 'Updating the summary…' : 'Writing the summary…'))}</p>` : entry.error ? `<p class="dialog-error" role="alert">${h(t(entry.error))}</p>` : '';
  const text = entry.text ? `${changeNotice(entry.changes)}<div id="ai-summary-text">${summaryText(entry)}<div class="row wrap"><button type="button" class="text-button" data-ai-copy>${h(t('Copy'))}</button><span class="small muted" role="status" data-ai-copied></span></div></div>` : '';
  return `<div id="ai-summary" data-ai-key="${h(key)}" ${entry.pending ? 'aria-busy="true"' : ''}>${header}${status || text ? `<div class="panel-body">${status}${text}</div>` : ''}</div>`;
}
async function generate(refresh) {
  const { body, key } = summaryRequest(), previous = summaries.get(key) || {}, name = app.record().patient.name;
  if (previous.pending) return;
  summaries.set(key, { ...previous, error: null, pending: true, refresh });
  updateSummary(key);
  try {
    const entry = await app.api('ai/summary', { ...body, refresh });
    if (summaries.get(key)?.recheck) summaries.delete(key);
    else summaries.set(key, entry);
    if (!updateSummary(key)) app.notify(t('The AI summary for {name} is ready.', { name }));
  } catch (error) {
    summaries.set(key, { ...(summaries.get(key)?.recheck ? {} : previous), error: error.message });
    updateSummary(key);
  }
}

async function format(button) {
  const target = app.dialog.querySelector('#' + CSS.escape(button.dataset.aiFormat));
  const status = app.dialog.querySelector('#' + CSS.escape(`${button.dataset.aiFormat}-ai-status`)), undo = app.dialog.querySelector('#' + CSS.escape(`${button.dataset.aiFormat}-ai-undo`));
  if (!target || !status || target.disabled || target.readOnly) return;
  if (!target.value.trim()) { status.textContent = t('Write or dictate the text first.'); return; }
  const { kind, section } = aiDocument(target), before = target.value;
  button.disabled = true;
  status.textContent = t('Formatting…');
  try {
    const { text } = await app.api('ai/format', { patientId: app.record().patient.id, kind, ...(section ? { section } : {}), text: before, language: getLanguage() });
    if (!target.isConnected) return;
    // Text typed or dictated while the request ran is kept: the answer would overwrite it.
    if (target.value !== before) { status.textContent = t('The text changed while formatting. Try again.'); return; }
    undoText.set(target.id, before);
    target.value = text;
    target.dispatchEvent(new Event('input', { bubbles: true }));
    undo.hidden = false;
    status.textContent = t('Formatted by AI. Review the text before saving.');
  } catch (error) {
    status.textContent = t(error.message);
  } finally { button.disabled = false; }
}

function undoFormat(button) {
  const target = app.dialog.querySelector('#' + CSS.escape(button.dataset.aiUndo));
  if (!target || !undoText.has(target.id)) return;
  target.value = undoText.get(target.id);
  undoText.delete(target.id);
  target.dispatchEvent(new Event('input', { bubbles: true }));
  button.hidden = true;
  app.dialog.querySelector('#' + CSS.escape(`${target.id}-ai-status`)).textContent = t('AI formatting undone.');
}

// ---- Live translation: each utterance is cut at the speaker's pause, written down and translated (server/ehr-ai.mjs ai/interpret). ----
// At the end the whole conversation is formatted as the field's document, after the clinician confirms the patient agreed.
const patientLanguages = [['auto', 'Detect automatically'], ['ru', 'Russian'], ['en', 'English'], ['uk', 'Ukrainian']];
async function readTurn(response, preview) {
  if (!response.headers.get('content-type')?.includes('application/x-ndjson')) return response.json();
  for await (const update of jsonLines(response.body)) {
    if (update.result) return update.result;
    if (update.error) return update;
    preview(update);
  }
  return { error: 'The AI service returned an error. Try again.' };
}
function openInterpreter(button) {
  const patientId = app.record().patient.id;
  const target = app.dialog.querySelector('#' + CSS.escape(button.dataset.aiInterpret));
  if (!target || target.disabled || target.readOnly) return;
  const panel = Object.assign(document.createElement('dialog'), { className: 'interpreter' });
  panel.setAttribute('aria-labelledby', 'interpreter-title');
  panel.innerHTML = `<div class="dialog-header compact-dialog-header"><div class="spread"><h2 id="interpreter-title">${h(t('Live translation'))}</h2><button type="button" class="close-button" data-interpret-close aria-label="${h(t('Close dialog'))}">${icon('close')}</button></div></div>
    <div class="dialog-body"><div class="row wrap interpreter-controls"><label class="field">${h(t('Patient’s language'))}<span class="select-wrap"><select data-interpret-language>${patientLanguages.map(([value, label]) => `<option value="${value}">${h(t(label))}</option>`).join('')}</select></span></label><button type="button" class="primary-button" data-interpret-toggle aria-pressed="false">${h(t('Start'))}</button></div>
    <p class="small muted" role="status" data-interpret-status>${h(t('Speak in turn. The transcript appears first, followed by the translation.'))}</p><ol class="interpreter-turns" data-interpret-turns aria-live="polite"></ol></div>
    <div class="dialog-footer"><button type="button" class="secondary-button" data-interpret-close>${h(t('Close'))}</button><button type="button" class="primary-button" data-interpret-finish disabled>${h(t('Create visit draft'))}</button></div>`;
  document.body.append(panel);
  const $ = selector => panel.querySelector(selector), status = $('[data-interpret-status]'), toggle = $('[data-interpret-toggle]'), finish = $('[data-interpret-finish]');
  const turns = [], waiting = [], language = $('[data-interpret-language]');
  const controller = new AbortController(), { signal } = controller;
  const clinician = getLanguage();
  let session = null, detectedAt = -1, running = 0;
  const patientLanguage = () => language.value === 'auto' ? turns[detectedAt]?.language || 'auto' : language.value;
  function processTurns() {
    if (signal.aborted) return;
    // The first reply needs to know which language the patient spoke.
    while (waiting.length && running < (patientLanguage() === 'auto' ? 1 : 2)) {
      running++;
      translateTurn(waiting.shift()).finally(() => { running--; processTurns(); });
    }
    finish.disabled = Boolean(session || running || !turns.some(Boolean));
  }
  async function translateTurn({ audio, item, index }) {
    const original = item.firstElementChild, translation = item.lastElementChild;
    const preview = update => {
      if (signal.aborted) return;
      if (update.text) original.textContent = update.text;
      if (update.translation) {
        translation.className = 'interpreter-translation';
        translation.textContent = update.translation;
      }
      if (item === item.parentElement?.lastElementChild) item.scrollIntoView({ block: 'nearest' });
    };
    try {
      const blob = await audio;
      if (signal.aborted) return;
      const encoded = await audioBase64(blob);
      if (signal.aborted || !target.isConnected || app.record()?.patient.id !== patientId) return;
      const result = await app.api('ai/interpret', { patientId, recordingConsent: true, audio: encoded, type: blob.type, language: clinician, patientLanguage: patientLanguage() },
        'POST', { Accept: 'application/x-ndjson' }, response => readTurn(response, preview), signal);
      if (signal.aborted) return;
      if (result.error) throw new Error(result.error);
      if (!result.text) { item.remove(); return; }
      turns[index] = result;
      if (result.language) {
        original.lang = result.language;
        if (result.language !== clinician && index > detectedAt) detectedAt = index;
      }
      preview(result);
      if (!result.translation) translation.textContent = t('The translation appears once the patient has spoken.');
    } catch (error) {
      translation.className = 'dialog-error';
      translation.setAttribute('role', 'alert');
      translation.textContent = t(error.message);
    } finally { item.removeAttribute('aria-busy'); }
  }
  function endSegment(segment, cancel = false) {
    const { recorder, chunks } = segment;
    if (cancel || !segment.speechStart) { recorder.stop(); return; }
    // Reserve the position before stop() dispatches its asynchronous data and stop events.
    const item = document.createElement('li');
    item.className = 'interpreter-turn';
    item.setAttribute('aria-busy', 'true');
    item.innerHTML = `<p class="interpreter-original"></p><p class="small muted">${h(t('Translating…'))}</p>`;
    $('[data-interpret-turns]').append(item);
    const audio = new Promise(resolve => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
    });
    waiting.push({ audio, item, index: turns.push(null) - 1 });
    recorder.stop();
    processTurns();
  }
  async function start() {
    if (!confirmRecording()) return;
    toggle.disabled = finish.disabled = true;
    status.textContent = t('Requesting microphone access…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (signal.aborted) { stream.getTracks().forEach(track => track.stop()); return; }
      session = { stream };
      const context = session.context = new AudioContext(), analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const record = () => {
        const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32000 }), chunks = [];
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.start();
        session.segment = { recorder, chunks, started: performance.now(), speechStart: 0, lastSound: 0 };
      };
      record();
      session.timer = setInterval(() => {
        const segment = session.segment, now = performance.now();
        const level = voiceLevel(analyser, samples);
        if (level > speechLevel) { segment.speechStart ||= now; segment.lastSound = now; }
        // Prefer natural pauses. Shorten the gap for longer phrases and bound continuous speech.
        // Rotate silent clips locally so the first word after a wait gets a full phrase window.
        const duration = now - segment.speechStart;
        const pause = duration >= 2000 ? 160 : 350;
        const phraseEnded = now - segment.lastSound >= pause || duration >= 3500;
        if (segment.speechStart ? phraseEnded : now - segment.started >= 2000) {
          endSegment(segment);
          record();
        }
      }, 40);
      toggle.setAttribute('aria-pressed', 'true'); toggle.textContent = t('Stop');
      finish.disabled = true;
      status.textContent = t('Listening. Speak in turn.');
    } catch (error) {
      stop(true);
      status.textContent = t(error?.name === 'NotAllowedError' ? 'Allow microphone access in your browser settings, then try dictation again.' : 'Dictation could not start. Check microphone permissions and try again.');
    } finally { toggle.disabled = false; processTurns(); }
  }
  // Stopping translates the last utterance; closing the panel throws it away.
  function stop(cancel = false) {
    if (!session) return;
    const ending = session;
    clearInterval(ending.timer);
    if (ending.segment?.recorder.state === 'recording') endSegment(ending.segment, cancel);
    ending.stream.getTracks().forEach(track => track.stop());
    ending.context?.close().catch(() => {});
    session = null;
    toggle.setAttribute('aria-pressed', 'false'); toggle.textContent = t('Start');
    status.textContent = t('Translation stopped.');
    processTurns();
  }
  async function createDraft() {
    finish.disabled = toggle.disabled = true;
    status.textContent = t('Formatting…');
    const conversation = turns.filter(Boolean).map(turn => `${turn.language ? `[${turn.language}] ` : ''}${turn.text}${turn.translation ? `\n[${t('Translation')}] ${turn.translation}` : ''}`).join('\n\n');
    try {
      const { text } = await app.api('ai/format', { patientId, ...aiDocument(target), text: conversation, language: clinician }, 'POST', {}, 'json', signal);
      if (signal.aborted || !target.isConnected) return;
      status.textContent = '';
      offerVisitDraft(target, status, text, () => close());
    } catch (error) { status.textContent = t(error.message); finish.disabled = false; }
    finally { toggle.disabled = false; }
  }
  function close() { controller.abort(); waiting.length = 0; stop(true); panel.close(); panel.remove(); }
  app.dialog.addEventListener('close', close, { signal });
  panel.addEventListener('click', event => {
    if (event.target.closest('[data-interpret-close]')) return close();
    if (event.target.closest('[data-interpret-toggle]')) return session ? stop() : start();
    if (event.target.closest('[data-interpret-finish]') && !finish.disabled) return createDraft();
  });
  panel.addEventListener('cancel', event => { event.preventDefault(); close(); });
  panel.showModal();
  toggle.focus();
}

export function installAi(context) {
  app = context;
  const click = event => {
    const toggle = event.target.closest('[data-ai-toggle]');
    if (toggle) {
      const text = app.root.querySelector('#ai-summary-text');
      text.hidden = !text.hidden;
      toggle.setAttribute('aria-expanded', String(!text.hidden));
      return;
    }
    const reference = event.target.closest('[data-ai-reference]');
    if (reference) return showSources(reference);
    const target = event.target.closest('[data-ai-summary], [data-ai-refresh], [data-ai-format], [data-ai-undo], [data-ai-copy], [data-ai-interpret]');
    if (!target) return;
    if (target.dataset.aiSummary !== undefined || target.dataset.aiRefresh !== undefined) return generate(target.dataset.aiRefresh !== undefined);
    if (target.dataset.aiFormat) return format(target);
    if (target.dataset.aiUndo) return undoFormat(target);
    if (target.dataset.aiInterpret) return openInterpreter(target);
    const box = target.closest('#ai-summary');
    navigator.clipboard?.writeText(summaries.get(box.dataset.aiKey)?.text || '').then(() => { box.querySelector('[data-ai-copied]').textContent = t('Copied.'); }, () => {});
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
}
