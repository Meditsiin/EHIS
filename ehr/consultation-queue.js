import { t } from './i18n.js';
import { getDemoNow } from './model.js';
import { departments } from './wards.js';
import { h, r, richText, panel, footer, errorBox, field } from './views.js';
import { staffPicker, staffPickerValues } from './staff-search.js';
import { eligibleConsultant, isAllocator, isSupervisor, openConsultation, teamMembers, absent } from './consultation-coverage.js';

const personName = (state, id) => h(state.demoUsers.find(person => person.id === id)?.name || id || '—');
const handover = (item,user) => item.routing?.handoverTo === user.id;
export const supervisorNeedsAccess = (item, note, user) => !!item.routing?.supervisorId && note?.authorId === user.id &&
  note.pendingReferralId === item.id && note.status === 'Awaiting signature' && note.audience === 'author-and-named' &&
  !note.allowedUserIds?.includes(item.routing.supervisorId);
export const consultationRole = (item,user) => {
  if (!item.routing || !user) return '';
  if (!openConsultation(item)) return item.handledById === user.id || item.routing.recipientIds.includes(user.id) ? 'Completed' : '';
  if (item.routing.unallocated && item.requesterId === user.id && !isAllocator(item,user)) return 'Unallocated';
  if (isAllocator(item,user) && item.routing.reason === 'Overdue') return 'Overdue';
  if (handover(item,user) || isAllocator(item,user) && item.status === 'Accepted') return 'Handover required';
  if (isAllocator(item,user)) return 'Awaiting assignment';
  if (isSupervisor(item,user)) return 'Supervising';
  if (item.routing.recipientIds.includes(user.id)) return item.routing.shared ? 'Team queue' : 'My consultations';
  return '';
};
const actionButton = (label, action, id) => `<button class="secondary-button" data-allocate="${action}" data-item="${h(id)}">${h(t(label))}</button>`;
export function allocationActions(item, user) {
  if (!item.routing || !openConsultation(item)) return '';
  const allocator = isAllocator(item,user);
  if (item.status === 'Requested') return allocator ? actionButton('Assign consultation','assign',item.id) + (eligibleConsultant(user) ? actionButton('Accept myself','take',item.id) : '') : '';
  const owner = item.routing.recipientIds.includes(user.id);
  return (handover(item,user) ? actionButton('Accept handover','take',item.id) : '') +
    (allocator || owner ? actionButton('Offer handover','offer',item.id) : '') +
    (allocator ? actionButton('Reassign with reason','override',item.id) : '');
}
export function routingText(route, state) {
  const duty = state.teamwork?.coverage?.find(row => row.id === route.dutyId);
  const values = [r(route.teamName), ...(duty?.title ? [r(duty.title)] : []), ...(duty?.from ? [duty.from + '–' + duty.until] : []), ...(route.phones || []).map(h)];
  if (route.shared) values.push(h(t('Team queue')));
  if (route.covering) values.push(h(t('Substitute')));
  if (route.recipientIds.length) values.push(route.recipientIds.map(id => personName(state,id)).join(', '));
  if (route.reason) values.push(`<span class="badge amber">${h(t(route.reason))}</span>`);
  if (route.unallocated) values.push(h(t('Unallocated')));
  if (route.allocatorIds.length) values.push(h(t('Responsible for allocation')) + ' · ' + route.allocatorIds.map(id => personName(state,id)).join(', '));
  if (route.supervisorId) values.push(h(t('Supervisor')) + ' · ' + personName(state,route.supervisorId));
  if (route.handoverTo) values.push(h(t('Handover offered to')) + ' · ' + personName(state,route.handoverTo));
  return values.join(' · ');
}
// The accepted owner answers from the row, unless an answer already awaits a supervisor's signature.
const answerable = (item, user, record) => item.status === 'Accepted' && item.routing.recipientIds.includes(user.id) &&
  !record?.notes?.some(note => note.pendingReferralId === item.id && note.status === 'Awaiting signature');
export function consultationPanel(app, records) {
  const { state, stamp } = app, user = state.currentUser;
  const labels = ['Unallocated','Overdue','Awaiting assignment','Handover required','My consultations','Team queue','Supervising','Team requests','Completed'];
  const groups = new Map(labels.map(label => [label,[]]));
  const rows = [...(state.teamwork?.coverage || []), ...(state.teamwork?.absences || [])], now = getDemoNow();
  const myTeam = item => { const team = rows.find(row => row.id === item.routing?.teamId); return !!team && teamMembers(team,rows,now).includes(user.id); };
  for (const item of state.referrals) {
    const role = consultationRole(item,user) || (openConsultation(item) && myTeam(item) ? 'Team requests' : '');
    if (role) groups.get(role).push(item);
  }
  const visible = labels.filter(label => groups.get(label).length);
  if (!visible.length) return '';
  const tab = visible.includes(state.consultationTab) ? state.consultationTab : visible[0];
  const alert = groups.get('Unallocated').length ? `<p class="badge amber" role="alert">${h(t('Review coverage now'))}</p>` : '';
  const tabs = visible.map(label => `<button data-consult-tab="${label}" aria-pressed="${tab === label}">${h(t(label))} (${groups.get(label).length})</button>`).join('');
  const bulk = tab === 'Awaiting assignment' && groups.get(tab).length > 1;
  const list = groups.get(tab).toSorted((a,b) => Date.parse(a.dueAt) - Date.parse(b.dueAt)).map(item => {
    const record = records.find(record => record.patient.id === item.patientId), patient = record?.patient;
    const warning = record?.notes?.some(note => supervisorNeedsAccess(item,note,user)) ?
      `<span class="badge amber">${h(t('Add the new supervisor to the note audience.'))}</span>` : '';
    const source = departments.flatMap(unit => unit.wards).find(ward => ward.id === item.origin.wardId);
    const intended = item.routing.intendedId ? ' · ' + personName(state,item.routing.intendedId) : '';
    const reason = item.routing.reason && openConsultation(item) ? `<span class="badge amber">${h(t(item.routing.reason))}</span>` : '';
    const selection = bulk ? `<input type="checkbox" data-consult-select="${h(item.id)}" aria-label="${h(patient?.name || item.patientId)}"/>` : '';
    return `<article class="work-task"><div>${selection} <button class="source-link" data-patient="${h(item.patientId)}">${h(patient?.name || item.patientId)}</button> <button class="text-button" data-referral="${h(item.id)}">${h(t('Request details'))}</button>
      · ${r(item.priority)} · ${stamp(item.dueAt)} ${warning} ${reason} ${item.routing.unallocated && openConsultation(item) ? h(t('Unallocated')) : ''}
      <p>${r(source?.label || item.requester)} → ${r(item.routing.teamName)}${intended} · ${r(item.status)}</p>${richText(item.question)}</div>
      <div class="work-task-actions">${allocationActions(item,user)}${item.status === 'Requested' && item.routing.recipientIds.includes(user.id) ? `<button class="secondary-button" data-referral-action="accept" data-referral-id="${h(item.id)}">${h(t('Accept'))}</button>` : ''}${answerable(item,user,record) ? `<button class="primary-button" data-referral-answer="${h(item.id)}">${h(t('Answer'))}</button>` : ''}<button class="secondary-button" data-referral="${h(item.id)}">${h(t('Open request'))}</button>${user.role === 'physiotherapist' && record && !record.restricted ? `<button class="secondary-button" data-spc-rehab="${h(item.patientId)}">${h(t('Rehabilitation plan'))}</button>` : ''}</div></article>`;
  }).join('');
  return panel('Consultations', `${alert}<div class="segmented wrap">${tabs}</div>${list}`, (bulk ? actionButton('Assign selected','assign','') : '') + `<button class="secondary-button" data-action="refresh-worklist">${h(t('Refresh'))}</button>`);
}

export function allocationClick(target, app) {
  const { state, dialog } = app;
  if (target.dataset.consultTab) {
    state.consultationTab = target.dataset.consultTab;
    app.render();
    return true;
  }
  const { allocate: action, item: id } = target.dataset;
  if (!action) return false;
  const ids = id ? [id] : [...document.querySelectorAll('[data-consult-select]:checked')].map(input => input.dataset.consultSelect);
  const selected = state.referrals.filter(row => ids.includes(row.id));
  const items = selected.map(({id,version}) => ({id,expectedVersion:version}));
  const rows = [...state.teamwork.coverage, ...state.teamwork.absences], now = getDemoNow();
  const teams = selected.map(item => rows.find(row => row.id === item.routing.teamId));
  const eligible = state.demoUsers.filter(person => eligibleConsultant(person) && !absent(rows,person.id,now) && teams.every(team => team && teamMembers(team,rows,now).includes(person.id)) && selected.every(item => item.handledById !== person.id));
  const title = { assign:'Assign consultation', take:'Accept consultation', offer:'Offer handover', override:'Reassign with reason' }[action];
  const save = (userId, reason) => app.saveChange('referrals/assign',{ items,action,userId,reason },'Consultation updated.',{errorId:'dialog-error'});
  if (action === 'take') {
    app.saveChange('referrals/assign',{items,action,userId:state.currentUser.id},'Consultation request accepted.',{errorId:'referral-error'});
    return true;
  }
  if (!items.length || !eligible.length) {
    app.openDialog(title,`<p>${h(t(items.length ? 'No available consultant covers all selected requests.' : 'Select consultations to assign.'))}</p>`,undefined,'Consultations');
    return true;
  }
  const reason = action === 'override' ? field('Reason','<textarea id="allocate-reason" required maxlength="500"></textarea>') : '';
  const patients = selected.map(row => h(app.records().find(record => record.patient.id === row.patientId)?.patient.name || row.patientId)).join(', ');
  app.openDialog(title,`<form id="allocate-form" class="stack"><strong>${patients}</strong>${staffPicker('allocate-user','Available consultant',eligible,null,{required:true})}<p id="allocate-load"></p>${reason}${errorBox()}</form>`,footer('allocate-form',title),'Consultations');
  const chosen = () => staffPickerValues(dialog,'allocate-user')[0];
  dialog.querySelector('#allocate-user').addEventListener('change', () => {
    const counts = state.teamwork.consultationLoad?.[chosen()] || { open:0, urgent:0 };
    dialog.querySelector('#allocate-load').textContent = t('Open consultations {open} · Urgent {urgent}',counts);
  });
  dialog.querySelector('#allocate-form').addEventListener('submit', event => {
    event.preventDefault();
    save(chosen(), dialog.querySelector('#allocate-reason')?.value);
  });
  return true;
}
