import { t, getLanguage, recordText } from './i18n.js';
import { h, icon, richText } from './views.js';
import { sourceCard } from './ai.js';
import { chatOptions, chatEfforts } from './settings.js';
import { chatActions, chatProposal } from './chat-actions.js';
import { workingRoleFor } from './navigation.js';

// A sibling of the frequently re-rendered workspace keeps the input, scroll
// position and pending turn intact. Only the launcher size is stored on disk.
export function installChat({ state, dialog, api, run }) {
  const host = document.createElement('div');
  host.className = 'ai-chat';
  document.body.append(host);
  const $ = selector => host.querySelector(selector);
  let scope, chartScope, current, choices, thread, preference;
  const clear = () => {
    thread = scope = chartScope = current = null;
    host.replaceChildren();
  };
  const attached = () => Boolean($('#chat-chart')?.checked);
  function setQuestion(value) {
    const input = $('#chat-input');
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const button = (id, symbol, label) => `<button type="button" class="icon-button" id="chat-${id}" title="${h(t(label))}" aria-label="${h(t(label))}">${icon(symbol)}</button>`;
  function reset() {
    thread = { history: [] };
    const prompts = attached()
      ? ['What changed during this visit?', 'Show lab results', 'How do I add a note?']
      : ['What can I do in this view?', 'How do I find lab trends?'];
    $('#chat-log').innerHTML = `<div class="chat-welcome">${icon('sparkle')}<strong>${h(t('How can I help?'))}</strong>
      <p>${h(t(attached() ? 'Ask about this chart, clinical topics or EHIS. I can prepare drafts for review.' : 'Ask about this view, EHIS or a clinical topic. No chart is attached.'))}</p>
      ${prompts.map(prompt => `<button type="button" class="secondary-button" data-chat-example>${h(t(prompt))}</button>`).join('')}</div>`;
    setQuestion('');
    $('#chat-status').textContent = '';
    $('#chat-log').removeAttribute('aria-busy');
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
    $('#chat-input').focus();
  }
  function minimise(focus = true) {
    $('#chat-panel').hidden = true;
    $('#chat-launcher').hidden = false;
    if (focus) $('#chat-launcher').focus();
  }
  function updateChart() {
    const record = current.record, encounter = record?.encounters.find(item => item.id === state.encounterId);
    $('#chat-context').innerHTML = record && !record.restricted ? `<label class="chat-chart"><input type="checkbox" id="chat-chart" checked/>
      <span>${h(t('Include chart'))} · <strong>${h(record.patient.name)}</strong> · ${h(encounter ? recordText(encounter.label) : t('All encounters'))}</span></label>` : '';
    reset();
  }
  function mount() {
    host.classList.toggle('chat-tucked', localStorage.getItem(preference) === 'true');
    host.innerHTML = `<button type="button" id="chat-launcher" aria-label="${h(t('Open AI assistant'))}" aria-controls="chat-panel" title="${h(t('Open AI assistant'))} (/)">${icon('chat')}</button>
      <section id="chat-panel" aria-labelledby="chat-title" hidden>
        <div class="chat-header">
          ${icon('sparkle')}<div><h2 id="chat-title">${h(t('AI assistant'))}</h2><p id="chat-view"></p></div>
          ${button('clear', 'refresh', 'New chat')}
          ${button('tuck', 'tuck', 'Tuck away assistant')}
          ${button('minimise', 'minimise', 'Minimise chat')}
        </div>
        <div id="chat-context"></div>
        <div role="log" aria-live="polite" id="chat-log"></div>
        <form id="chat-form">
          <div id="chat-status" role="status"></div>
          <div class="chat-composer">
            <textarea id="chat-input" rows="2" maxlength="3000" autocomplete="off" aria-label="${h(t('Ask the assistant'))}" placeholder="${h(t('Ask the assistant'))}"></textarea>
            <button type="submit" id="chat-send" aria-label="${h(t('Send message'))}" title="${h(t('Send message'))}">${icon('send')}</button>
          </div>
          <div class="chat-options">
            <label>${h(t('AI model'))}<select id="chat-model">${choices.map(({ id, name }) => `<option value="${id}" ${state.settings.aiModel === id ? 'selected' : ''}>${h(name)}</option>`).join('')}</select></label>
            <label>${h(t('Thinking effort'))}<select id="chat-effort"></select></label>
          </div>
          <p class="chat-disclaimer">${h(t('Messages and any included chart go to the AI service. Verify answers before use.'))}</p>
        </form>
      </section>`;
    effortOptions();
  }
  function sync(context) {
    const user = state.currentUser;
    choices = chatOptions(user, state.roles, state.settings);
    if (!choices.length) { clear(); return; }
    current = context;
    const key = JSON.stringify([user.id, workingRoleFor(user), user.roles, user.permissions, user.documentAccess, user.fieldAccess, user.studyIds,
      state.settings.aiProvider, state.settings.aiModel, choices, getLanguage()]);
    if (scope !== key) {
      scope = key;
      chartScope = null;
      preference = 'ehr.chatTucked.' + user.id;
      mount();
    }
    // Drop the previous chart's conversation and pending replies without closing the panel.
    const chartKey = JSON.stringify([state.role, state.hospitalId, context.record?.patient.id, context.record?.restricted, context.record && state.encounterId]);
    if (chartScope !== chartKey) {
      chartScope = chartKey;
      updateChart();
    }
    $('#chat-view').textContent = context.label;
  }
  const scroll = () => { $('#chat-log').scrollTop = $('#chat-log').scrollHeight; };
  function addReply(result, question) {
    const sources = result.sources?.length ? `<details class="chat-sources"><summary>${h(t('Chart sources'))} (${result.sources.length})</summary>${result.sources.map(source => sourceCard(source, false)).join('')}</details>` : '';
    $('#chat-log').insertAdjacentHTML('beforeend', `<div class="chat-answer">${richText(result.message)}${sources}</div>`);
    const actions = attached() ? chatActions(state.currentUser) : [];
    const proposal = chatProposal(actions, result);
    if (!proposal) return;
    const apply = document.createElement('button');
    apply.className = 'secondary-button';
    apply.type = 'button';
    apply.dataset.chatAction = proposal.action;
    apply.textContent = t(actions.find(item => item.id === proposal.action).label);
    const owner = thread;
    apply.onclick = () => {
      if (thread !== owner || !attached() || !chatProposal(chatActions(state.currentUser), proposal)) return;
      if (!run(proposal, question)) {
        $('#chat-status').textContent = t('Could not open this draft. Check for an unfinished entry or use the chart controls.');
        return;
      }
      apply.remove();
      if (dialog.open) minimise(false);
    };
    $('#chat-log').lastElementChild.append(apply);
  }
  async function send() {
    const input = $('#chat-input'), question = input.value.trim(), owner = thread;
    if (!question || owner.pending || dialog.open) return;
    const body = { text: question, history: owner.history, language: getLanguage(), view: current.view, workspace: state.role,
      model: $('#chat-model').value, effort: $('#chat-effort').value };
    if (attached()) {
      body.patientId = current.record.patient.id;
      body.encounterId = state.encounterId && state.encounterId !== 'all' ? state.encounterId : null;
    }
    owner.pending = true;
    setQuestion('');
    input.focus();
    $('.chat-welcome')?.remove();
    $('[data-chat-action]')?.remove();
    $('#chat-log').insertAdjacentHTML('beforeend', `<div class="chat-question">${h(question)}</div>`);
    $('#chat-log').setAttribute('aria-busy', 'true');
    $('#chat-status').textContent = t('Thinking…');
    scroll();
    try {
      const result = await api('ai/chat', body);
      if (thread !== owner) return;
      addReply(result, question);
      owner.history = [...owner.history, { question, answer: result.message.slice(0, 4000) }].slice(-4);
      $('#chat-status').textContent = '';
    } catch (error) {
      if (thread !== owner) return;
      $('#chat-status').textContent = t(error.message);
      if (!input.value) setQuestion(question);
    } finally {
      if (thread === owner) {
        owner.pending = false;
        $('#chat-send').disabled = !input.value.trim();
        $('#chat-log').removeAttribute('aria-busy');
        scroll();
      }
    }
  }
  host.addEventListener('submit', event => { event.preventDefault(); send(); });
  host.addEventListener('input', () => { $('#chat-send').disabled = thread.pending || !$('#chat-input').value.trim(); });
  host.addEventListener('change', event => {
    if (event.target.id === 'chat-model') effortOptions();
    if (event.target.id === 'chat-chart') { reset(); $('#chat-input').focus(); }
  });
  host.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.id === 'chat-launcher') open();
    if (target.id === 'chat-clear') { reset(); $('#chat-input').focus(); }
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
      minimise();
    } else if (event.key === 'Enter' && !event.shiftKey && event.target.id === 'chat-input') {
      event.preventDefault();
      send();
    }
  });
  return { sync, clear };
}
