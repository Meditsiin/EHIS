import { t, getLanguage, recordText } from './i18n.js';
import { h, icon, searchableSelect } from './views.js';
import { audioBase64, speechLevel, voiceLevel } from './audio.js';
import { confirmRecording } from './ai.js';
import { bindVoiceEdit } from './voice-edit.js';
import { canStartHistory } from './documents.js';
import { writableTypes } from './chat-actions.js';
import { isOpenConsultationRecipient } from './referrals.js';
import { allows } from './permissions.js';
import { encounterDiagnoses } from './diagnoses.js';
import { homeCourseEnded } from './model.js';

const label = key => h(t(key));
const supported = () => Boolean(globalThis.MediaRecorder && navigator.mediaDevices?.getUserMedia);
const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());
const clock = seconds => [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');

// A named or accepted request belongs to that consultant even when the whole service can see it.
export function visitDraftOptions(user, record, visit, referrals = [], previousKind) {
  const types = writableTypes(user).filter(type => type.id !== 'medical-history' || canStartHistory(record, visit));
  const consulting = visit && referrals.some(item => {
    if (item.patientId !== record.patient.id || item.encounterId !== visit.id || item.requesterId === user.id) return false;
    const owner = item.handledById || item.consultantId;
    return (!owner || owner === user.id) && isOpenConsultationRecipient(item, user);
  });
  const preferences = [previousKind, visit?.type === 'Outpatient' && 'outpatient', consulting && 'consultation',
    'medical-history', 'nursing-history', 'clinical'];
  const kind = preferences.find(id => types.some(type => type.id === id)) || types[0]?.id;
  return { types, kind };
}

export function chatVoice({ host, state, dialog, api, record, thread, finish }) {
  const $ = selector => host.querySelector(selector);
  let recording, preparing;
  const drafts = new Map();
  const status = () => $('#chat-visit').hidden ? $('#chat-status') : $('#visit-status');
  const modeOpen = () => Boolean($('#chat-visit') && !$('#chat-visit').hidden);
  function release(session) {
    clearInterval(session.timer);
    stopTracks(session.stream);
    session.context?.close().catch(() => {});
    session.context = session.stream = null;
  }
  function cancel() {
    const session = recording;
    if (!session) return;
    recording = null;
    session.abort.abort();
    if (session.recorder?.state === 'recording') session.recorder.stop();
    release(session);
    session.box.replaceChildren();
    if (session.edit) {
      session.edit.button.hidden = Boolean(session.edit.button.parentElement.querySelector('[data-voice-apply]'));
      if (!session.finished) session.message.textContent = '';
      return;
    }
    session.field.readOnly = false;
    session.message.textContent = '';
    $('#chat-panel')?.removeAttribute('data-recording');
    if (!modeOpen()) $('#chat-context').inert = false;
  }
  function reset(clear = false) {
    cancel();
    preparing = null;
    if (clear) drafts.clear();
    else if (thread()?.scope && !drafts.get(thread().scope)?.text) drafts.delete(thread().scope);
    if (!$('#chat-visit')) return;
    $('#chat-context').inert = false;
    $('#chat-visit').removeAttribute('aria-busy');
    $('#chat-visit').hidden = true;
    $('#chat-visit').replaceChildren();
  }
  function sync() {
    reset();
    const owner = thread();
    $('#chat-ask').hidden = !state.voiceModel;
    $('#chat-start-visit').hidden = !(owner.chart.patientId && state.role === 'clinician' && writableTypes(state.currentUser).length);
  }
  function capture(initial) {
    const owner = thread();
    if (recording || preparing || !writableTypes(state.currentUser).length) return;
    if (!owner.chart.encounterId) {
      $('#chat-status').textContent = t('Select a visit in the chart before starting a visit draft.');
      return;
    }
    const chart = record(), visit = chart?.encounters.find(item => item.id === owner.chart.encounterId);
    const area = $('#chat-visit'), draft = initial || drafts.get(owner.scope) || { text: '' };
    const { types, kind } = visitDraftOptions(state.currentUser, chart, visit, state.referrals, draft.kind);
    if (!kind) return;
    draft.kind = kind;
    drafts.set(owner.scope, draft);
    $('#chat-context').inert = true;
    area.hidden = false;
    area.innerHTML = `<div class="chat-history-heading"><button type="button" class="icon-button" id="visit-back" aria-label="${label('Back to chat')}">${icon('arrowLeft')}</button>
      <strong>${label('Visit draft')}</strong></div>
      <label class="field">${label('Document type')}${searchableSelect('visit-kind', 'Document type', types.map(type => [type.id, recordText(type.label)]), draft.kind)}</label>
      ${state.voiceModel ? `<div class="visit-record-options">
        <button type="button" class="secondary-button" data-voice="conversation">${icon('mic')}${label('Patient conversation')}</button>
        <button type="button" class="secondary-button" data-voice="solo">${icon('mic')}${label('Dictate alone')}</button>
      </div>` : ''}
      <div id="visit-recording" class="chat-record-line"></div>
      <label class="field visit-transcript">${label('Transcript')}
        <textarea id="visit-text" rows="6" maxlength="40000" spellcheck="true" placeholder="${label('Review or paste a fictional transcript here.')}">${h(draft.text)}</textarea></label>
      <p class="chat-disclaimer">${label('Preparing a draft sends the transcript to the AI service and saves it in chat history. Review each item before saving to the chart.')}</p>
      <div id="visit-status" role="status"></div>
      <button type="button" class="primary-button" id="visit-prepare">${icon('sparkle')}${label('Open draft')}</button>`;
    const field = $('#visit-text'), prepare = $('#visit-prepare');
    field.oninput = () => {
      draft.text = field.value;
      prepare.hidden = !field.value.trim();
      prepare.disabled = field.value.length > field.maxLength;
    };
    field.oninput();
    $('#visit-kind').onchange = event => { draft.kind = event.target.value; };
    $('#visit-back').focus();
  }
  async function prepare() {
    const owner = thread(), draft = drafts.get(owner.scope);
    if (!draft?.text.trim() || preparing || recording || owner.pending) return;
    const token = preparing = {}, id = crypto.randomUUID();
    const area = $('#chat-visit');
    const controls = area.querySelectorAll('button, input, select, textarea');
    for (const control of controls) control.inert = true;
    area.setAttribute('aria-busy', 'true');
    const message = status();
    message.innerHTML = `${label('Preparing visit draft…').replace(/…$/, '')}<span class="chat-pulse" aria-hidden="true"><i></i><i></i><i></i></span>`;
    try {
      const result = await api('ai/visit-draft', { ...owner.chart, chatId: id, text: draft.text, kind: draft.kind,
        language: getLanguage(), ...model() });
      if (token !== preparing || thread() !== owner) return;
      drafts.delete(owner.scope);
      finish(id, { question: draft.text, result });
    } catch (error) {
      if (token === preparing) message.textContent = t(error.message);
    } finally {
      if (token === preparing) {
        preparing = null;
        for (const control of controls) control.inert = false;
        area.removeAttribute('aria-busy');
      }
    }
  }
  const model = () => ({ model: $('#chat-model').value, effort: $('#chat-effort').value });
  function bindNote(form, fromVisit) {
    if (!state.voiceModel || !thread() || !record() || !supported() || !$('#chat-model')) return;
    bindVoiceEdit(form, { patientId: record().patient.id, api, model, fromVisit,
      start: edit => start('edit', edit), cancel: () => { if (recording?.edit) cancel(); } });
  }
  async function start(mode, edit) {
    if (recording || preparing || !thread() || thread().pending || dialog.open !== Boolean(edit) || !state.voiceModel) return;
    const message = edit?.message || status();
    if (!supported()) { message.textContent = t('Dictation could not start. Check microphone permissions and try again.'); return; }
    if (edit ? !window.confirm(t('Send your voice and current note text to the AI service to propose changes? Use fictional data only.'))
      : mode === 'conversation' ? !confirmRecording() : !window.confirm(t('Send your voice to the speech service for transcription? Use fictional data only.'))) return;
    const owner = thread(), question = mode === 'question';
    const field = edit ? null : $(question ? '#chat-input' : '#visit-text');
    const box = edit?.box || $(question ? '#chat-recording' : '#visit-recording');
    const visit = !question && !edit;
    const session = recording = { message, field, box, edit, abort: new AbortController() };
    const valid = () => recording === session && thread() === owner && box.isConnected;
    if (edit) edit.button.hidden = true;
    else {
      field.readOnly = true;
      $('#chat-context').inert = true;
      $('#chat-panel').setAttribute('data-recording', mode);
    }
    message.textContent = t('Requesting microphone access…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!valid()) { stopTracks(stream); return; }
      session.stream = stream;
      const recorder = session.recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
      const chunks = [];
      let size = 0;
      recorder.ondataavailable = event => {
        if (!event.data.size) return;
        chunks.push(event.data);
        size += event.data.size;
        if (size >= 5_500_000 && recorder.state === 'recording') recorder.stop();
      };
      recorder.onerror = () => { if (valid()) { cancel(); message.textContent = t('The recording could not be read. Try dictation again.'); } };
      recorder.onstop = async () => {
        release(session);
        if (!valid()) return;
        box.replaceChildren();
        message.textContent = t('Writing down the dictation…');
        let errorText = '';
        try {
          const audio = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          if (!audio.size) throw new Error(t('No speech was detected. Try dictation again.'));
          const encoded = await audioBase64(audio);
          if (!valid()) return;
          const { text } = await api('ai/assistant-audio', { ...(edit?.chart || owner.chart), mode, language: getLanguage(), audio: encoded, type: audio.type, recordingConsent: true },
            'POST', {}, 'json', session.abort.signal);
          if (!valid()) return;
          if (!text) throw new Error(t('No speech was detected. Try dictation again.'));
          if (edit) {
            await edit.propose(text, session.abort.signal);
            session.finished = true;
            return;
          }
          const next = [field.value, text].filter(Boolean).join(question ? ' ' : '\n');
          if (next.length > field.maxLength) {
            // Keep the entire recognition result available to edit, never silently truncate it.
            errorText = t('Shorten the transcript before continuing.');
          }
          field.value = next;
          field.dispatchEvent(new Event('input', { bubbles: true }));
          if (visit && session.openDraft && !errorText) {
            cancel();
            await prepare();
          } else field.focus();
        } catch (error) { errorText = t(error.message); }
        finally {
          if (valid()) {
            cancel();
            if (!session.finished) message.textContent = errorText;
          }
        }
      };
      const started = performance.now();
      let lastSound = 0;
      let analyser, samples;
      if (globalThis.AudioContext) {
        const context = session.context = new AudioContext();
        analyser = context.createAnalyser();
        context.createMediaStreamSource(stream).connect(analyser);
        samples = new Float32Array(analyser.fftSize);
      }
      recorder.start(1000);
      message.textContent = '';
      box.innerHTML = `<span class="chat-live">${label('Recording')} <time>00:00</time></span><meter min="0" max="1" value="0" aria-label="${label('Voice activity')}"></meter>
        <button type="button" class="${visit ? 'primary-button' : 'secondary-button'}" data-voice-stop>${visit ? label('Finish and open draft') : label('Stop')}</button>
        ${visit ? `<button type="button" class="secondary-button" data-transcript-only>${label('Transcript only')}</button>` : ''}
        <button type="button" class="text-button" data-voice-cancel>${label('Cancel')}</button>`;
      const stop = box.querySelector('[data-voice-stop]');
      stop.onclick = () => {
        if (recorder.state !== 'recording') return;
        session.openDraft = visit;
        recorder.stop();
      };
      if (visit) box.querySelector('[data-transcript-only]').onclick = () => { if (recorder.state === 'recording') recorder.stop(); };
      stop.focus();
      const elapsed = box.querySelector('time'), meter = box.querySelector('meter');
      session.timer = setInterval(() => {
        if (!valid() || recorder.state !== 'recording') return;
        const now = performance.now(), seconds = Math.floor((now - started) / 1000);
        elapsed.textContent = clock(seconds);
        if (analyser) {
          const level = voiceLevel(analyser, samples);
          meter.value = Math.min(1, level * 10);
          if (level > speechLevel) lastSound = now;
        }
        // End a short question on silence. A natural pause never ends a visit.
        if (seconds >= (question ? 90 : 1200) || (question && lastSound && now - lastSound > 1600)) recorder.stop();
      }, 100);
    } catch (error) {
      if (!valid()) return;
      cancel();
      message.textContent = t(error.name === 'NotAllowedError' ? 'Allow microphone access in your browser settings, then try dictation again.' : 'Dictation could not start. Check microphone permissions and try again.');
    }
  }
  host.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-voice-cancel')) cancel();
    if (button.dataset.voice) start(button.dataset.voice);
    if (button.id === 'chat-start-visit') capture();
    if (button.id === 'visit-prepare') prepare();
    if (button.id === 'visit-back') back();
  });
  function back() {
    if (recording) { cancel(); return true; }
    if (!modeOpen()) return false;
    if (!preparing) { reset(); $('#chat-start-visit').focus(); }
    return true;
  }
  window.addEventListener('pagehide', cancel);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
  const observer = new MutationObserver(() => {
    if (!recording) return;
    if (!recording.box.isConnected || dialog.open !== Boolean(recording.edit) || document.documentElement.hasAttribute('data-staff-screen') || document.body.classList.contains('navigation-open')) cancel();
  });
  for (const element of [document.documentElement, document.body]) observer.observe(element, { attributes: true, attributeFilter: ['data-staff-screen', 'class'] });
  observer.observe(dialog, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
  return { sync, reset, cancel, back, capture, bindNote, modeOpen, busy: () => Boolean(recording || preparing) };
}

export function visitChecks(checks = []) {
  return checks.length ? `<div class="visit-checks"><strong>${label('Check the wording')}</strong>${checks.map(row =>
    `<div>${h(row.label)} · <q>${h(row.quote)}</q></div>`).join('')}</div>` : '';
}

export function visitReview({ visit, question }, { user, open, correct }) {
  const box = document.createElement('div');
  box.className = 'chat-review';
  const actions = (rows, key, title, action, name) => !rows.length ? '' : `<h3>${label(title)}</h3>` +
    rows.map((row, i) => `<div class="chat-proposal"><div><strong>${h(name(row))}</strong><q>${h(row.quote)}</q></div>
      <span class="small" hidden>${label('Already recorded')}</span>
      <button type="button" class="secondary-button" data-review="${key}" data-index="${i}">${label(action)}</button></div>`).join('');
  box.innerHTML = `<details class="visit-original"><summary>${label('Transcript')}</summary><p>${h(question)}</p>
    <button type="button" class="text-button" data-correct>${icon('edit')}${label('Edit transcript')}</button></details>
    <p class="chat-disclaimer">${label('AI-generated draft. Check it against the record before using it.')}</p>
    ${visit.sections.length ? `<details class="visit-proposal" open><summary>${label('Original draft')} · ${h(recordText(visit.title))}</summary>
      ${visitChecks(visit.checks)}
      ${visit.sections.map((row, i) => `<div class="chat-section">
        <label><input type="checkbox" data-section="${i}" checked/><strong>${h(row.label)}</strong></label>
        <p>${h(row.text)}</p><details><summary>${label('Source')}</summary><q>${h(row.quote)}</q></details></div>`).join('')}
      <button type="button" class="secondary-button" data-review="note">${label('Review entry draft')}</button></details>` : visitChecks(visit.checks)}
    ${allows(user, 'recordHomeMedication') ? actions(visit.medicines, 'medicine', 'Home medications', 'Review medicine',
      row => [row.name, row.dose].filter(Boolean).join(' ')) : ''}
    ${allows(user, 'diagnose') ? actions(visit.diagnoses, 'diagnosis', 'Diagnoses', 'Review diagnosis',
      row => row.code + ' · ' + (getLanguage() === 'et' && row.et || row.name)) : ''}
    <div role="status"></div>`;
  box.onchange = () => { box.querySelector('[data-review="note"]').disabled = !box.querySelector('[data-section]:checked'); };
  function show(key, item) {
    const opened = open(key, item);
    box.querySelector('[role="status"]').textContent = opened ? '' : t('Could not open this draft. Check for an unfinished entry or use the chart controls.');
    if (opened && key === 'note') box.querySelector('.visit-proposal').open = false;
  }
  function openNote() {
    if (!visit.sections.length || box.querySelector('[data-review="note"]').hidden) return;
    const text = [...box.querySelectorAll('[data-section]:checked')].map(input => {
      const row = visit.sections[input.dataset.section];
      return row.label + ':\n' + row.text;
    }).join('\n\n');
    if (text) show('note', { kind: visit.kind, text, transcript: question, checks: visit.checks });
  }
  box.onclick = event => {
    const target = event.target.closest('button');
    if (target?.hasAttribute('data-correct')) return correct();
    const key = target?.dataset.review;
    if (!key) return;
    if (key === 'note') return openNote();
    show(key, (key === 'medicine' ? visit.medicines : visit.diagnoses)[target.dataset.index]);
  };
  // Update only the actions after a chart save so section choices and open quotes stay intact.
  const buttons = box.querySelectorAll('.chat-proposal button');
  function refresh(record) {
    const note = box.querySelector('[data-review="note"]');
    if (note && visit.kind === 'medical-history') {
      note.hidden = !canStartHistory(record, record.encounters.find(item => item.id === visit.encounterId));
      for (const input of box.querySelectorAll('[data-section]')) input.hidden = note.hidden;
    }
    const diagnoses = encounterDiagnoses(record, visit.encounterId);
    for (const button of buttons) {
      const { review, index } = button.dataset;
      const exists = review === 'diagnosis' ? diagnoses.some(item => item.code === visit.diagnoses[index].code)
        : record.homeMedications?.some(item => item.status === 'Taking' && !homeCourseEnded(item) &&
          [item.name, recordText(item.name)].some(name => name?.toLowerCase() === visit.medicines[index].name.toLowerCase()));
      button.hidden = Boolean(exists);
      button.previousElementSibling.hidden = !exists;
    }
  }
  return { box, refresh, openNote };
}
