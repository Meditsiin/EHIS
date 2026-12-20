import { t, getLanguage, recordText } from './i18n.js';
import { h, icon, richText } from './views.js';
import { sourceCard } from './ai.js';
import { chatOptions, chatEfforts } from './settings.js';
import { chatActions, chatProposal } from './chat-actions.js';
import { workingRoleFor } from './navigation.js';
import { chatVoice, visitReview } from './chat-voice.js';
import { hospitals } from './wards.js';

// A sibling of the frequently re-rendered workspace keeps the input, scroll
// position and pending turn intact. Only the launcher size goes into localStorage.
export function installChat({ state, dialog, api, run, review }) {
  const host = document.createElement('div');
  host.className = 'ai-chat';
  document.body.append(host);
  const $ = selector => host.querySelector(selector);
  let scope, chartScope, current, choices, thread, preference, reviewPanel;
  // Cache recent threads for immediate switching. Older transcripts load on demand.
  let chats = [], draftTimer;
  const saves = new Set();
  const voice = chatVoice({ host, state, dialog, api, record: () => current?.record, thread: () => thread, finish(id, turn) {
    selectThread({ ...newThread(), id, turns: [turn] });
    $('#chat-log').scrollTop = 0;
    // Only the explicit finish action may open the editor. Reopening history never does.
    if (!$('#chat-panel').hidden && !dialog.open && !document.hidden && !document.documentElement.hasAttribute('data-staff-screen')) reviewPanel?.openNote();
  } });
  const clear = () => {
    voice.reset(true);
    clearTimeout(draftTimer);
    chats = [];
    thread = scope = chartScope = current = reviewPanel = null;
    host.replaceChildren();
  };
  const attached = () => Boolean($('#chat-chart')?.checked);
  const historyRequest = (owner, data) => api('profile/chat-history', data, 'POST', { 'X-EHR-Hospital': owner.hospitalId });
  function flushDraft() {
    clearTimeout(draftTimer);
    const owner = thread;
    if (owner?.dirty) {
      owner.dirty = false;
      const save = historyRequest(owner, { ...owner.chart, action: 'draft', id: owner.id, draft: owner.draft })
        .catch(error => {
          if (owner === thread) {
            owner.dirty = true;
            $('#chat-status').textContent = t(error.message);
          }
        }).finally(() => saves.delete(save));
      saves.add(save);
    }
    return Promise.all(saves);
  }
  window.addEventListener('pagehide', flushDraft);
  function setQuestion(value) {
    const input = $('#chat-input');
    thread.draft = input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const button = (id, symbol, label) => `<button type="button" class="icon-button" id="chat-${id}" title="${h(t(label))}" aria-label="${h(t(label))}">${icon(symbol)}</button>`;
  function remember() {
    if (!thread) return;
    chats = chats.filter(item => item !== thread);
    if (thread.turns.length || thread.draft.trim()) chats.unshift(thread);
    chats.length = Math.min(chats.length, 30);
  }
  function historyRow(item) {
    const first = item.turns[0], last = item.turns.at(-1);
    const preview = item.pending ? t('Thinking…') : item.draft || last?.result?.message;
    return `<strong>${h(first?.question || item.draft)}</strong>
      <span>${h(first ? preview : t('Draft'))}</span>`;
  }
  async function loadHistory(offset = 0) {
    const owner = thread, list = $('#chat-saved'), status = $('#chat-history-status');
    status.textContent = t('Loading history…');
    $('#chat-more').hidden = true;
    try {
      const { items, more } = await historyRequest(owner, { action: 'list', ...owner.chart, offset });
      if (!list.isConnected) return;
      for (const item of items) {
        if (chats.some(chat => chat.id === item.id)) continue;
        list.insertAdjacentHTML('beforeend', `<button type="button" data-chat-saved="${h(item.id)}">
          <strong>${h(item.title)}</strong><span>${h(item.preview ?? t('Draft'))}</span></button>`);
      }
      status.textContent = $('[data-chat-index],[data-chat-saved]') ? '' : t('No chats yet.');
      $('#chat-more').hidden = !more;
      $('#chat-more').dataset.offset = offset + items.length;
    } catch (error) { status.textContent = t(error.message); }
  }
  async function openSaved(target) {
    const owner = thread, id = target.dataset.chatSaved;
    target.disabled = true;
    try {
      const saved = await historyRequest(owner, { action: 'open', ...owner.chart, id });
      if (!target.isConnected) return;
      selectThread({ ...newThread(), ...saved, id });
      $('#chat-input').focus();
    } catch (error) {
      if (target.isConnected) {
        target.disabled = false;
        $('#chat-history-status').textContent = t(error.message);
      }
    }
  }
  const hospitalName = () => recordText(hospitals.find(item => item.id === state.hospitalId)?.label || state.hospitalId);
  async function clearHistory() {
    if (!window.confirm(t('Permanently delete all your assistant chats and drafts at {hospital}, including those for other patients?', { hospital: hospitalName() }))) return;
    const owner = thread, panel = $('#chat-panel');
    panel.inert = true;
    try {
      await flushDraft();
      if (thread !== owner) return;
      await historyRequest(owner, { action: 'clear' });
      if (!panel.isConnected) return;
      voice.reset(true);
      chats = [];
      thread = null;
      selectThread();
    } catch (error) {
      if (panel.isConnected) $('#chat-history-status').textContent = t(error.message);
    } finally {
      panel.inert = false;
      if (panel.isConnected) $('#chat-input').focus();
    }
  }
  function showSettings(show) {
    $('#chat-settings').setAttribute('aria-expanded', String(show));
    $('#chat-options').hidden = !show;
  }
  function showHistory(show) {
    showSettings(false);
    $('#chat-history').setAttribute('aria-expanded', String(show));
    $('#chat-threads').hidden = !show;
    $('#chat-log').hidden = $('#chat-form').hidden = show;
    if (!show) {
      $('#chat-threads').replaceChildren();
      return;
    }
    const items = chats.filter(item => item.scope === thread.scope);
    $('#chat-threads').innerHTML = `<div class="chat-history-heading">
      ${button('back', 'arrowLeft', 'Back to chat')}<strong>${h(t('Chat history'))}</strong></div>
      <div class="chat-history-tools"><span>${h(hospitalName())}</span>
        <button type="button" class="text-button" id="chat-delete">${h(t('Clear history'))}</button></div>
      ${items.map(item => `<button type="button" data-chat-index="${chats.indexOf(item)}" ${item === thread ? 'aria-current="true"' : ''}>
        ${historyRow(item)}</button>`).join('')}
      <div id="chat-saved"></div><p role="status" id="chat-history-status"></p>
      <button type="button" class="text-button" id="chat-more" hidden>${h(t('Load more'))}</button>`;
    $('#chat-back').focus();
    loadHistory();
  }
  function newThread() {
    const chart = attached() ? { patientId: current.record.patient.id,
      encounterId: state.encounterId && state.encounterId !== 'all' ? state.encounterId : null } : {};
    return { id: crypto.randomUUID(), hospitalId: state.hospitalId, scope: JSON.stringify(chart), chart, turns: [], draft: '' };
  }
  function selectThread(next) {
    flushDraft();
    remember();
    thread = next || newThread();
    reviewPanel = null;
    voice.sync();
    showHistory(false);
    $('#chat-log').replaceChildren();
    if (!thread.turns.length) welcome();
    for (const turn of thread.turns) {
      if (!turn.result?.visit) addQuestion(turn.question);
      if (turn.result) addReply(turn);
    }
    setQuestion(thread.draft);
    $('#chat-follow').setAttribute('aria-expanded', String(Boolean(thread.draft)));
    updateStatus();
    if (thread.turns.length && !thread.turns.at(-1).result?.visit) scroll();
    else $('#chat-log').scrollTop = 0;
  }
  function welcome() {
    const prompts = attached()
      ? ['What changed during this visit?', 'Show lab results', 'How do I add a note?']
      : ['What can I do in this view?', 'How do I find lab trends?', 'How do I merge duplicate patient records?'];
    $('#chat-log').innerHTML = `<div class="chat-welcome">${icon('sparkle')}<strong>${h(t('How can I help?'))}</strong>
      <p>${h(t(attached() ? 'Ask about this chart, clinical topics or EHIS. I can prepare drafts for review.' : 'Ask about this view, EHIS or a clinical topic. No chart is attached.'))}</p>
      ${prompts.map(prompt => `<button type="button" class="secondary-button" data-chat-example>${h(t(prompt))}</button>`).join('')}</div>`;
  }
  function updateStatus() {
    const status = $('#chat-status');
    if (thread.pending) {
      $('#chat-log').setAttribute('aria-busy', 'true');
      status.innerHTML = `${h(t('Thinking…').replace(/…$/, ''))}<span class="chat-pulse" aria-hidden="true"><i></i><i></i><i></i></span>`;
    } else {
      $('#chat-log').removeAttribute('aria-busy');
      status.textContent = thread.error || '';
    }
    $('#chat-start-visit').disabled = $('#chat-ask').disabled = Boolean(thread.pending);
    $('#chat-send').disabled = Boolean(thread.pending) || !thread.draft.trim();
  }
  function effortOptions() {
    const selected = choices.find(item => item.id === $('#chat-model').value);
    const select = $('#chat-effort'), previous = select.value;
    select.innerHTML = chatEfforts.filter(([id]) => selected.efforts.includes(id))
      .map(([id, label]) => `<option value="${id}">${h(t(label))}</option>`).join('');
    select.value = selected.efforts.includes(previous) ? previous : selected.efforts.includes('medium') ? 'medium' : 'low';
  }
  function open() {
    $('#chat-launcher').hidden = true;
    $('#chat-panel').hidden = false;
    showHistory(false);
    if (voice.modeOpen()) $('#visit-text').focus();
    else $('#chat-input').focus();
  }
  function minimise(focus = true) {
    voice.cancel();
    showHistory(false);
    $('#chat-panel').hidden = true;
    $('#chat-launcher').hidden = false;
    if (focus) $('#chat-launcher').focus();
  }
  function updateChart() {
    const record = current.record, encounter = record?.encounters.find(item => item.id === state.encounterId);
    $('#chat-context').innerHTML = record && !record.restricted ? `<label class="chat-chart"><input type="checkbox" id="chat-chart" checked/>
      <span>${h(t('Include chart'))} · <strong>${h(record.patient.name)}</strong> · ${h(encounter ? recordText(encounter.label) : t('All encounters'))}</span></label>` : '';
    selectThread();
  }
  function mount() {
    host.classList.toggle('chat-tucked', localStorage.getItem(preference) === 'true');
    const launch = h(t('Open Eia, the AI assistant'));
    host.innerHTML = `<button type="button" id="chat-launcher" aria-label="${launch}" aria-controls="chat-panel" title="${launch} (/)">${icon('chat')}</button>
      <section id="chat-panel" aria-labelledby="chat-title" hidden>
        <div class="chat-header">
          ${icon('sparkle')}<div><h2 id="chat-title">Eia <span>${h(t('AI assistant'))}</span></h2><p id="chat-view"></p></div>
          ${button('settings', 'settings', 'Chat settings')}
          ${button('history', 'clock', 'Chat history')}
          ${button('clear', 'plus', 'New chat')}
          ${button('tuck', 'tuck', 'Tuck away Eia')}
          ${button('minimise', 'minimise', 'Minimise chat')}
        </div>
        <div id="chat-options" class="chat-options" hidden>
          <label>${h(t('AI model'))}<select id="chat-model">${choices.map(({ id, name }) => `<option value="${id}" ${state.settings.aiModel === id ? 'selected' : ''}>${h(name)}</option>`).join('')}</select></label>
          <label>${h(t('Thinking effort'))}<select id="chat-effort"></select></label>
        </div>
        <div id="chat-context"></div>
        <div id="chat-threads" hidden></div>
        <div id="chat-visit" hidden></div>
        <div role="log" aria-live="polite" id="chat-log"></div>
        <form id="chat-form">
          <button type="button" class="text-button" id="chat-follow" aria-expanded="false">${h(t('Ask a follow-up'))}${icon('chevronDown')}</button>
          <div class="chat-voice-tools">
            <button type="button" class="text-button" id="chat-ask" data-voice="question">${icon('mic')}${h(t('Ask aloud'))}</button>
            <button type="button" class="text-button" id="chat-start-visit">${icon('note')}${h(t('Visit draft'))}</button>
          </div>
          <div id="chat-recording" class="chat-record-line"></div>
          <div id="chat-status" role="status"></div>
          <div class="chat-composer">
            <textarea id="chat-input" rows="3" maxlength="3000" autocomplete="off" aria-label="${h(t('Ask Eia'))}" placeholder="${h(t('Ask Eia'))}"></textarea>
            <button type="submit" id="chat-send" aria-label="${h(t('Send message'))}" title="${h(t('Send message'))}">${icon('send')}</button>
          </div>
          <p class="chat-disclaimer">${h(t('Messages and any included chart go to the AI service. Verify answers before use.'))}</p>
        </form>
      </section>`;
    $('#chat-settings').setAttribute('aria-controls', 'chat-options');
    $('#chat-history').setAttribute('aria-controls', 'chat-threads');
    effortOptions();
  }
  function sync(context) {
    const user = state.currentUser;
    choices = chatOptions(user, state.roles, state.settings);
    if (!choices.length) { clear(); return; }
    const key = JSON.stringify([user.id, state.role, state.hospitalId, workingRoleFor(user), user.roles, user.permissions, user.documentAccess, user.fieldAccess, user.studyIds,
      state.settings.aiProvider, state.settings.aiModel, state.voiceModel, choices, getLanguage()]);
    if (scope !== key) {
      if (current && thread && state.hospitalId !== thread.hospitalId) flushDraft();
      clear();
      scope = key;
      preference = 'ehr.chatTucked.' + user.id;
      mount();
    }
    current = context;
    // Never restore another chart implicitly, even on a return visit.
    const patientId = context.record?.patient.id;
    const chartKey = JSON.stringify([patientId, Boolean(context.record?.restricted), context.record && state.encounterId]);
    if (chartScope !== chartKey) {
      if (context.record?.restricted) {
        voice.reset(true);
        chats = chats.filter(item => item.chart.patientId !== patientId);
        if (thread?.chart.patientId === patientId) thread = null;
      }
      chartScope = chartKey;
      updateChart();
    }
    reviewPanel?.refresh(context.record);
    $('#chat-view').textContent = context.label;
  }
  const scroll = () => { $('#chat-log').scrollTop = $('#chat-log').scrollHeight; };
  function addQuestion(question) {
    $('#chat-log').insertAdjacentHTML('beforeend', `<div class="chat-question">${h(question)}</div>`);
  }
  function availableActions() {
    return chatActions(state.currentUser, { workspace: state.role, language: getLanguage(), attached: attached(),
      orderConfig: state.orderConfig, hospitalId: state.hospitalId, scores: state.patientCase?.scores });
  }
  function addReply(turn) {
    const { result, question } = turn;
    if (result.visit) {
      const owner = thread;
      const visit = { ...result.visit, title: result.message, encounterId: owner.chart.encounterId };
      reviewPanel = visitReview({ visit, question }, {
        user: state.currentUser,
        correct: () => voice.capture({ kind: visit.kind, text: question }),
        open: (key, item) => thread === owner && attached() && review(owner.chart, key, item),
      });
      reviewPanel.refresh(current.record);
      $('#chat-log').append(reviewPanel.box);
      return;
    }
    const sources = result.sources?.length ? `<details class="chat-sources"><summary>${h(t('Chart sources'))} (${result.sources.length})</summary>${result.sources.map(source => sourceCard(source, false)).join('')}</details>` : '';
    $('#chat-log').insertAdjacentHTML('beforeend', `<div class="chat-answer">${richText(result.message)}${sources}</div>`);
    if (turn !== thread.turns.at(-1) || turn.applied) return;
    const actions = availableActions();
    const proposal = chatProposal(actions, result);
    if (!proposal) return;
    const apply = document.createElement('button');
    apply.className = 'secondary-button';
    apply.type = 'button';
    apply.dataset.chatAction = proposal.action;
    const action = actions.find(item => item.id === proposal.action);
    if (proposal.action === 'open') {
      const [id, destination] = action.fields.target.options.find(([id]) => id === proposal.values[0].value);
      apply.textContent = ['duplicate', 'search'].includes(id) ? destination : t('Open {destination}', { destination });
    } else apply.textContent = t(action.label);
    const owner = thread;
    const active = () => thread === owner && apply.isConnected && !$('#chat-panel').hidden && !$('#chat-log').hidden && !owner.pending &&
      turn === owner.turns.at(-1) && !turn.applied && Boolean(owner.chart.patientId) === attached() &&
      owner.hospitalId === state.hospitalId && Boolean(chatProposal(availableActions(), proposal));
    apply.onclick = async () => {
      if (!active()) return;
      apply.disabled = true;
      const opened = await run(proposal, turn, owner.chart, active);
      if (opened !== true) {
        apply.disabled = false;
        if (active()) $('#chat-status').textContent = t(opened || 'This step is unavailable here. Check your access, the selected visit and any unfinished work.');
        return;
      }
      turn.applied = true;
      apply.remove();
      if (thread === owner) $('#chat-status').textContent = '';
      if (dialog.open) minimise(false);
    };
    $('#chat-log').lastElementChild.append(apply);
  }
  async function send() {
    const input = $('#chat-input'), question = input.value.trim(), owner = thread;
    if (!question || owner.pending || dialog.open || voice.busy() || voice.modeOpen() || input.value.length > input.maxLength) return;
    showSettings(false);
    const history = owner.turns.slice(-4).map(({ question, result }) => {
      if (!result.visit) return { question, answer: result.message.slice(0, 4000) };
      // Follow-ups can refer to proposals without forwarding the full transcript as a new question.
      const { sections, medicines, diagnoses } = result.visit;
      const answer = [t('AI-generated draft. Check it against the record before using it.'),
        ...sections.map(row => row.label + ': ' + row.text),
        ...medicines.map(row => [row.name, row.dose].filter(Boolean).join(' ')),
        ...diagnoses.map(row => row.code + ' ' + row.name)].join('\n');
      return { question: t('Visit draft') + ' · ' + result.message, answer: answer.slice(0, 4000) };
    });
    const body = { text: question, chatId: owner.id, ...owner.chart, history, language: getLanguage(), view: current.view, workspace: state.role,
      model: $('#chat-model').value, effort: $('#chat-effort').value };
    clearTimeout(draftTimer);
    owner.dirty = false;
    const turn = { question };
    owner.turns.push(turn);
    owner.pending = true;
    owner.error = '';
    remember();
    setQuestion('');
    input.focus();
    $('.chat-welcome')?.remove();
    $('[data-chat-action]')?.remove();
    addQuestion(question);
    updateStatus();
    scroll();
    try {
      if (saves.size) await Promise.all(saves);
      if (!chats.includes(owner) && thread !== owner) return;
      turn.result = await api('ai/chat', body, 'POST', { 'X-EHR-Hospital': owner.hospitalId });
      if (thread === owner) addReply(turn);
    } catch (error) {
      owner.turns.pop();
      owner.error = t(error.message);
      if (!owner.draft) owner.draft = question;
      if (thread === owner) {
        $('#chat-log').lastElementChild.remove();
        if (!owner.turns.length) welcome();
        if (!input.value) setQuestion(owner.draft);
      }
    } finally {
      owner.pending = false;
      const row = $(`[data-chat-index="${chats.indexOf(owner)}"]`);
      if (row) row.innerHTML = historyRow(owner);
      if (thread === owner) {
        updateStatus();
        scroll();
      }
    }
  }
  host.addEventListener('submit', event => { event.preventDefault(); send(); });
  host.addEventListener('input', event => {
    if (event.target.id !== 'chat-input') return;
    if (thread.draft !== event.target.value) {
      thread.draft = event.target.value;
      thread.dirty = true;
      clearTimeout(draftTimer);
      draftTimer = setTimeout(flushDraft, 500);
    }
    $('#chat-send').disabled = thread.pending || !thread.draft.trim() || event.target.value.length > event.target.maxLength;
  });
  host.addEventListener('change', event => {
    if (event.target.id === 'chat-model') effortOptions();
    if (event.target.id === 'chat-chart') { selectThread(); $('#chat-input').focus(); }
  });
  host.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.id === 'chat-launcher') open();
    if (target.id === 'chat-settings') {
      showSettings($('#chat-options').hidden);
      if (!$('#chat-options').hidden) $('#chat-model').focus();
    }
    if (target.id === 'chat-start-visit' || target.id === 'visit-prepare' || target.dataset.voice) showSettings(false);
    if (target.id === 'chat-follow') {
      const expand = target.getAttribute('aria-expanded') !== 'true';
      target.setAttribute('aria-expanded', String(expand));
      if (expand) $('#chat-input').focus();
    }
    if (target.id === 'chat-delete') clearHistory();
    if (target.id === 'chat-more') loadHistory(Number(target.dataset.offset));
    if (target.hasAttribute('data-chat-saved')) openSaved(target);
    if (target.id === 'chat-history') {
      flushDraft();
      remember();
      showHistory($('#chat-threads').hidden);
      if ($('#chat-threads').hidden) $('#chat-input').focus();
    }
    if (target.id === 'chat-back') { showHistory(false); $('#chat-input').focus(); }
    if (target.id === 'chat-clear' || target.hasAttribute('data-chat-index')) {
      const next = chats[target.dataset.chatIndex];
      if (next && next.scope !== thread.scope) return;
      selectThread(next);
      $('#chat-input').focus();
    }
    if (target.id === 'chat-minimise' || target.id === 'chat-tuck') {
      const tuck = target.id === 'chat-tuck';
      host.classList.toggle('chat-tucked', tuck);
      localStorage.setItem(preference, String(tuck));
      minimise();
    }
    if (target.hasAttribute('data-chat-example')) {
      setQuestion(target.textContent);
      $('#chat-input').focus();
    }
  });
  document.addEventListener('keydown', event => {
    if (!thread || dialog.open || event.isComposing || event.defaultPrevented || document.body.classList.contains('navigation-open') || document.documentElement.hasAttribute('data-staff-screen')) return;
    if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.matches('input,select,textarea') && !event.target.isContentEditable) {
      event.preventDefault();
      open();
    } else if (event.key === 'Escape' && !$('#chat-panel').hidden) {
      event.preventDefault();
      if (!$('#chat-options').hidden) {
        showSettings(false);
        $('#chat-settings').focus();
        return;
      }
      if (voice.back()) return;
      if ($('#chat-threads').hidden) minimise();
      else { showHistory(false); $('#chat-input').focus(); }
    } else if (event.key === 'Enter' && !event.shiftKey && event.target.id === 'chat-input') {
      event.preventDefault();
      send();
    }
  });
  return { sync, clear, flushDraft, bindNote: voice.bindNote };
}
