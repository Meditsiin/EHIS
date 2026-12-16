import { t } from './i18n.js';
import { addButton, field, h, select } from './views.js';
import { profileFields } from './profile-settings.js';
import { canUseWorkspace } from './navigation.js';
import { canWriteSummary, caseNoticeFields } from './discharge.js';

const initial = (user, key, options) => user.preferences?.[key] ?? (options ? options[0][0] : true);

export function profileControls(user, draft) {
  const controls = {};
  for (const [key, [label, options]] of Object.entries(profileFields(user))) {
    const id = 'profile-' + key;
    const value = draft?.values[id] ?? initial(user, key, options);
    controls[key] = options
      ? field(label, select(id, label, options.map(([id, name]) => [id, h(t(name))]), value))
      : `<label class="check-row"><input type="checkbox" id="${id}" ${value ? 'checked' : ''}/>${h(t(label))}</label>`;
  }
  const { theme, density, textSize, messageDuration, patientBadges, teamBadges, ...work } = controls;
  return {
    work: Object.values(work).join(''),
    display: `<fieldset class="profile-section"><legend>${h(t('Display and notifications'))}</legend>
      <div class="field-grid profile-display">${theme}${density}${textSize}${messageDuration}</div>
      <div class="profile-badges">${patientBadges || ''}${teamBadges || ''}</div>
      ${canWriteSummary(user) ? `<details class="profile-options" id="profile-notices" ${draft?.noticesOpen ? 'open' : ''}>
        <summary>${h(t('Case notifications'))}</summary>${caseNoticeFields(draft?.notices || user.caseNotifications || {})}
      </details>` : ''}
    </fieldset>`,
    phrases: canUseWorkspace(user, 'clinician') ? `<details class="profile-options" id="profile-phrases" ${draft?.phrasesOpen ? 'open' : ''}>
      <summary>${h(t('Manage quick phrases'))}</summary>
      <p class="small muted">${h(t('Personal text snippets. Type .code in the note, then press Space or Tab to expand.'))}</p>
      <div class="stack" data-profile-phrases>${(draft?.phrases || user.phrases || []).map(phraseRow).join('')}</div>
      ${addButton('Add quick phrase', 'data-profile-add-phrase')}
    </details>` : '',
  };
}

function phraseRow({ code = '', text = '' }) {
  return `<div class="profile-phrase">
    ${field('Short code', `<input data-code maxlength="20" value="${h(code)}" autocomplete="off" required/>`)}
    ${field('Phrase', `<textarea rows="2" maxlength="2000" required>${h(text)}</textarea>`)}
    <button type="button" class="text-button" data-profile-delete-phrase>${h(t('Delete'))}</button>
  </div>`;
}

export function editProfilePhrases(form, button) {
  const row = button.closest('.profile-phrase');
  if (row) {
    const code = row.querySelector('[data-code]').value;
    if (code && !confirm(t('Delete quick phrase .{code}?', { code }))) return;
    row.remove();
    form.querySelector('[data-profile-add-phrase]').focus();
  } else {
    const list = form.querySelector('[data-profile-phrases]');
    list.insertAdjacentHTML('beforeend', phraseRow({}));
    list.lastElementChild.querySelector('input').focus();
  }
}

const readNotices = form => Object.fromEntries([...form.querySelectorAll('[data-notice]')].map(input => [input.dataset.notice, input.checked]));
const readPhrases = form => [...form.querySelectorAll('.profile-phrase')].map(row => ({
  code: row.querySelector('[data-code]').value.trim(), text: row.querySelector('textarea').value,
}));

export function profileDraft(form) {
  const values = Object.fromEntries([...form.querySelectorAll('select, input[type="password"], input[type="checkbox"][id]')]
    .map(element => [element.id, element.type === 'checkbox' ? element.checked : element.value]));
  return { values, passwordOpen: form.querySelector('.profile-password')?.open,
    phrases: readPhrases(form), phrasesOpen: form.querySelector('#profile-phrases')?.open,
    notices: readNotices(form), noticesOpen: form.querySelector('#profile-notices')?.open };
}

export function profileUpdates(form, user) {
  const updates = {}, viewDefaults = {};
  for (const [key, [, options]] of Object.entries(profileFields(user))) {
    const control = form.querySelector('#profile-' + key);
    const value = options ? control.value : control.checked;
    if (value !== initial(user, key, options)) viewDefaults[key] = value;
  }
  if (Object.keys(viewDefaults).length) updates.viewDefaults = viewDefaults;
  const notices = readNotices(form);
  if (Object.entries(notices).some(([key, enabled]) => enabled !== (user.caseNotifications?.[key] !== false))) updates.caseNotifications = notices;
  const phrases = readPhrases(form);
  if (form.querySelector('#profile-phrases') && JSON.stringify(phrases) !== JSON.stringify(user.phrases || [])) updates.phrases = phrases;
  return updates;
}
