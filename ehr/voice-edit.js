import { t, getLanguage } from './i18n.js';
import { h, icon } from './views.js';

// Capture the live editors, including manual edits. No changes are written until
// the clinician has seen the diff and chosen to apply it to this same draft.
export function bindVoiceEdit(form, { patientId, start, cancel, api, model, fromVisit }) {
  const $ = selector => form.querySelector(selector);
  const body = $('#note-body'), type = $('#note-kind'), encounter = $('#note-encounter');
  const panel = document.createElement('div');
  panel.className = 'voice-edit';
  if (!fromVisit) panel.classList.add('history-voice-edit');
  panel.innerHTML = `<button type="button" class="text-button" data-voice-edit>${icon('mic')}${h(t('Update by voice'))}</button>
    <div class="chat-record-line"></div><div class="small" role="status"></div><div class="voice-changes"></div>`;
  form.closest('dialog').querySelector('.dialog-footer').prepend(panel);
  const button = panel.querySelector('[data-voice-edit]'), box = panel.querySelector('.chat-record-line');
  const message = panel.querySelector('[role=status]'), preview = panel.querySelector('.voice-changes');
  const clear = () => {
    preview.replaceChildren();
    message.textContent = '';
    button.hidden = false;
  };
  const stale = () => {
    clear();
    message.textContent = t('The entry changed. Repeat the voice edit to use the latest text.');
  };
  box.onclick = event => {
    if (event.target.closest('[data-voice-cancel]')) cancel();
  };
  button.onclick = () => {
    if (!form.isConnected) return;
    if (!encounter?.value) { message.textContent = t('Select a visit in the chart before starting a visit draft.'); return; }
    const encounterId = encounter.value, kind = type.value;
    if (form.querySelector('.history-preview:not([hidden])')) form.closest('dialog').querySelector('[data-history-preview]')?.click();
    const sections = [...form.querySelectorAll('[data-history-field]')];
    const fields = sections.length ? sections : [body];
    const active = Math.max(0, fields.findIndex(field => field.hasAttribute('data-current-field')));
    const values = fields.map(field => field.value);
    const original = body.value;
    const current = () => form.isConnected && type.value === kind && encounter.value === encounterId &&
      body.value === original && fields.every((field, i) => field.isConnected && field.value === values[i]);
    const chart = { patientId, encounterId };
    start({
      chart, message, box, button,
      async propose(text, signal) {
        if (!current()) { stale(); return; }
        message.textContent = t('Preparing changes…');
        const { changes } = await api('ai/visit-edit', { ...chart, kind, values, active, text, language: getLanguage(), ...model() },
          'POST', {}, 'json', signal);
        if (signal.aborted) return;
        if (!current()) { stale(); return; }
        message.textContent = '';
        preview.innerHTML = `<q>${h(text)}</q>${changes.map(({ index, before, after }) =>
          `<div class="note-diff"><strong>${h(fields[index].getAttribute('aria-label'))}</strong>${before ? `<del>${h(before)}</del> ` : ''}<ins>${h(after)}</ins></div>`).join('')}
          <div class="row"><button type="button" class="secondary-button" data-voice-apply>${h(t('Apply changes'))}</button>
            <button type="button" class="text-button" data-voice-discard>${h(t('Discard'))}</button></div>`;
        preview.querySelector('[data-voice-discard]').onclick = clear;
        const apply = preview.querySelector('[data-voice-apply]');
        apply.onclick = () => {
          if (!current()) { stale(); return; }
          // Set all values before the form's normal input handler serializes the sections.
          for (const { index, before, after } of changes) {
            const value = values[index];
            fields[index].value = before ? value.replace(before, () => after) : [value, after].filter(Boolean).join('\n');
          }
          clear();
          const first = fields[changes[0].index];
          first.dispatchEvent(new Event('input', { bubbles: true }));
          first.focus();
        };
        apply.focus({ preventScroll: true });
      },
    });
  };
  for (const control of [type, encounter]) control?.addEventListener('change', () => { cancel(); clear(); });
}
