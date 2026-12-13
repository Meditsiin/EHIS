import { t } from './i18n.js';
import { h, field, select } from './views.js';
import { staffPicker, staffPickerValues, setStaffPickerValues } from './staff-search.js';

export function noteAudienceFields(note, people, user) {
  const named = note?.audience === 'author-and-named';
  const colleagues = people.filter(person => person.baseRoles?.length && person.id !== user.id).map(person => ({ ...person, roles: person.baseRoles }));
  return `<details${named ? ' open' : ''}><summary>${h(t('Note audience'))}</summary>${field('Note audience', select('note-audience', 'Note audience', [['all-clinical', h(t('Clinical readers of this chart'))], ['author-and-named', h(t('Author and named colleagues'))]], note?.audience || 'all-clinical'))}<div id="note-named-readers"${named ? '' : ' hidden'}>${staffPicker('note-allowed-users', 'Named readers', colleagues, note?.allowedUserIds || [], { multiple: true })}<p class="small muted">${h(t('Named readers still need access to the patient chart. This audience also applies to revisions and exports.'))}</p></div></details>`;
}
export function syncNoteAudience(form) {
  const named = form.querySelector('#note-audience').value === 'author-and-named', readers = form.querySelector('#note-named-readers');
  readers.hidden = !named;
  if (named) readers.closest('details').open = true;
  setStaffPickerValues(form, 'note-allowed-users', staffPickerValues(form, 'note-allowed-users'));
}
export function readNoteAudience(form) {
  const audience = form.querySelector('#note-audience').value;
  return { audience, allowedUserIds: audience === 'author-and-named' ? staffPickerValues(form, 'note-allowed-users') : [] };
}
export function copyNoteAudience(source, form) {
  form.querySelector('#note-audience').value = source.audience || 'all-clinical';
  form.querySelector('#note-allowed-users').value = JSON.stringify([source.authorId, ...(source.allowedUserIds || [])]);
  syncNoteAudience(form);
}
