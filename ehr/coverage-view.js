import { t } from './i18n.js';
import { getDemoNow } from './model.js';
import { departments } from './wards.js';
import { referralSpecialties } from './referrals.js';
import { teamMembers, leader, dutyWindow, scheduledDuty, eligibleConsultant, eligibleCoordinator, activeAt, onDuty, absent } from './consultation-coverage.js';
import { h, r, icon, panel, field, select, searchableSelect, addButton, errorBox, footer, showError } from './views.js';
import { staffPicker, staffPickerValues } from './staff-search.js';

const titles = { consultTeam: 'Consultation team', leadership: 'Leadership appointment', rotation: 'Team rotation', consultDuty: 'Consultation duty', cover: 'Assign substitute' };
const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const sources = () => [['emergency',t('Emergency department')],['wardCall',t('Off-hours ward consultations')],['inpatient',t('Other inpatient wards')],['all',t('All departments')],['onCall',t('On-call consultant')], ...departments.flatMap(unit => [['unit:' + unit.id, r(unit.label)], ...unit.wards.map(ward => ['ward:' + ward.id,r(ward.label)])])];
export const sourceName = duty => sources().find(([key]) => key === duty.source)?.[1] || h(duty.source);
const check = (name, value, checked, label) => `<label class="check-row"><input type="checkbox" name="${name}" value="${h(value)}" ${checked ? 'checked' : ''}/>${label}</label>`;
const button = (label, attr) => `<button type="button" class="secondary-button" ${attr}>${h(t(label))}</button>`;
const add = (kind, label, parent = '') => addButton(label, `data-coverage="${kind}" data-parent="${h(parent)}"`);
const edit = row => `<button class="text-button" data-coverage="${row.kind}" data-entry="${h(row.id)}">${icon('edit')}${h(t('Edit'))}</button>`;
function context(app) {
  const { teamwork, demoUsers, currentUser: me, teamworkUi } = app.state;
  const unit = departments.find(row => row.id === teamworkUi.unitId) || departments[0];
  const rows = [...teamwork.coverage, ...teamwork.absences], now = getDemoNow();
  const people = demoUsers.filter(eligibleConsultant);
  const name = id => h(demoUsers.find(person => person.id === id)?.name || id || '—');
  const manager = me.admin || me.headOf === unit.id;
  const canCover = team => manager || team.wardId && leader(rows, unit.id, team.wardId) === me.id;
  return { rows, unit, people, manager, canCover, me, name, now };
}
// Facts as labelled fields and duties as a table, like "On duty now", so a head can compare them at a glance.
const label = text => h(t(text));
const facts = items => `<dl class="consult-facts">${items.filter(([,value]) => value).map(([label,value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
export function coverageView(app) {
  const { rows, unit, manager, canCover, me, name, now } = context(app);
  const period = row => app.stamp(row.start) + ' – ' + (row.end ? app.stamp(row.end) : h(t('No end date')));
  // An open-ended entry that has started only needs its dates once it ends or has yet to start.
  const limits = row => row.end || Date.parse(row.start) > Date.parse(now) ? `<small>${period(row)}</small>` : '';
  const ward = id => id ? r(unit.wards.find(row => row.id === id)?.label || id) : r(unit.label);
  const local = rows.filter(row => row.unitId === unit.id);
  const active = row => row.kind === 'consultDuty' ? onDuty(row, now) : activeAt(row, now);
  const badge = row => active(row) ? ` <span class="badge teal">${h(t('Active'))}</span>` : '';
  const unavailable = id => absent(rows,id,now) ? ` <span class="badge amber">${h(t('Unavailable'))}</span>` : '';
  const head = app.state.demoUsers.find(person => person.headOf === unit.id);
  const leads = local.filter(row => row.kind === 'leadership').map(row => [ward(row.wardId) + ' · ' + label(row.acting ? 'Acting head' : 'Unit head'),
    `${name(row.userId)}${badge(row)}${(me.admin || manager && row.wardId) ? ' ' + edit(row) : ''}${limits(row)}`]);
  const headings = field('Department', searchableSelect('tw-unit','Department',departments.map(item => [item.id,r(item.label)]),unit.id));
  const controls = (app.state.careView === 'consultants' ? '' : button('Staff schedule','data-coverage-view="roster"')) + (manager ? add('consultTeam','Add consultation team') : '') + (unit.emergency ? '' : button('Report absence','data-tw-absence-new'));
  const sections = local.filter(row => row.kind === 'consultTeam').map(team => {
    const duties = local.filter(row => row.teamId === team.id && row.kind === 'consultDuty');
    const members = team.memberIds.map(id => name(id) + unavailable(id)).join(', ');
    const rotations = local.filter(row => row.teamId === team.id && row.kind === 'rotation').map(row => `<span>${name(row.userId)}${badge(row)}${manager ? ' ' + edit(row) : ''}${limits(row)}</span>`).join('');
    const schedule = duties.map(duty => {
      const substitute = canCover(team) && duty.userId ? button('Assign substitute', `data-coverage="cover" data-parent="${h(duty.id)}"`) : '';
      const weekdays = duty.days.length === 7 ? t('Every day') : duty.days.map(index => t(days[index])).join(', ');
      const assigned = duty.coordinatorId ? name(duty.coordinatorId) + `<small>${h(t('Coordinator'))}</small>`
        : duty.vacant ? `<span class="badge amber">${h(t('Unfilled'))}</span>` : duty.userId ? name(duty.userId) + unavailable(duty.userId) : `<span class="muted">${h(t('Team queue'))}</span>`;
      const covers = local.filter(row => row.kind === 'cover' && row.dutyId === duty.id).map(row =>
        `<small>${h(t('Substitute'))} · ${name(row.replacementId)}${badge(row)}${canCover(team) ? ' ' + edit(row) : ''}</small><small>${period(row)}</small>`).join('');
      return `<tr>
        <th scope="row">${r(duty.title || team.name)}${badge(duty)}</th>
        <td class="consult-person">${assigned}${covers}</td>
        <td class="consult-number">${duty.phone ? `<span class="consult-phone">${h(duty.phone)}</span>` : '—'}</td>
        <td class="consult-hours">${duty.from ? duty.from + '–' + duty.until : h(t('All day'))}<small>${h(weekdays)}</small>${limits(duty)}</td>
        <td class="consult-source">${sourceName(duty)}</td>
        <td class="consult-actions"><div>${manager ? edit(duty) : ''}${substitute}</div></td>
      </tr>`;
    }).join('');
    const table = schedule ? `<div class="table-scroll consult-live consult-duties"><table aria-label="${h(team.name)}">
      <thead><tr>${['Duty title','Consultant','Duty phone','Time','Consultations from'].map(label => `<th scope="col">${h(t(label))}</th>`).join('')}<th scope="col"><span class="sr-only">${h(t('Actions'))}</span></th></tr></thead>
      <tbody>${schedule}</tbody></table></div>` : '';
    const actions = manager ? edit(team) + add('rotation','Add rotation',team.id) + add('consultDuty','Add duty',team.id) : '';
    return panel(team.name, facts([[label('Receiving unit'),ward(team.wardId)],[label('Specialty'),r(referralSpecialties.find(item => item.id === team.specialtyId)?.label)],
      [label('Supervisor'),name(team.supervisorId)],[label('Team members'),members],[label('Team rotation'),rotations]]) + table, actions);
  }).join('');
  return `<div class="row wrap consult-coverage-actions">${headings}${controls}</div>` + panel('Leadership assignments',
    facts([[label('Department head'),head && name(head.id)], ...leads]),
    manager ? add('leadership','Add appointment') : '') + sections;
}

function editor(app, { coverage: kind, entry, parent, coverDate }) {
  const { unit, me, rows, people, name, now, canCover } = context(app);
  const row = rows.find(item => item.id === entry);
  const base = rows.find(item => item.id === (row?.dutyId || parent) && item.kind === 'consultDuty');
  const duty = coverDate ? scheduledDuty(base,rows,coverDate) : row?.kind === 'cover' ? {...base,userId:row.userId} : base;
  const interval = coverDate && dutyWindow(duty,coverDate);
  const team = rows.find(item => item.id === (row?.teamId || duty?.teamId || parent) && item.kind === 'consultTeam');
  const doctors = people.filter(item => item.role === 'doctor' && !item.supervised);
  const pick = (label, candidates, id = row?.userId, required = true) => staffPicker('cv-person',label,candidates,id,{required});
  const wards = [...(me.admin || kind === 'consultTeam' ? [['',r(unit.label)]] : []), ...unit.wards.map(item => [item.id,r(item.label)])];
  const wardChoice = () => field('Receiving unit', select('cv-ward','Receiving unit',wards,row?.wardId));
  const members = () => people.filter(person => team.memberIds.includes(person.id) || rows.some(item => item.teamId === team.id && item.kind === 'rotation' && item.userId === person.id));
  const absence = duty && rows.find(item => item.kind === 'absence' && item.userId === duty.userId && Date.parse(item.end) > Date.parse(now));
  const start = row?.start || interval?.start || (absence && Date.parse(absence.start) > Date.parse(now) ? absence.start : now);
  const end = row ? row.end : interval?.end || absence?.end || (['cover','rotation'].includes(kind) ? new Date(Date.parse(start) + 86400000).toISOString() : '');
  const period = `<div class="field-grid">${app.timeField('cv-start','Start',start)}${app.timeField('cv-end',['rotation','cover'].includes(kind) ? 'End' : 'End (optional)',end)}</div>`;
  let form = '';
  if (kind === 'leadership') form = wardChoice() + pick('Unit head',doctors) + check('acting','1',row?.acting,h(t('Acting head')));
  if (kind === 'consultTeam') form = field('Team name',`<input id="cv-name" required maxlength="80" value="${h(row?.name || '')}"/>`) +
    field('Specialty',searchableSelect('cv-specialty','Specialty',referralSpecialties.filter(item => me.admin ? !rows.some(c => c.kind === kind && c.specialtyId === item.id && c.unitId !== unit.id) : rows.some(c => c.kind === kind && c.specialtyId === item.id && c.unitId === unit.id)).map(item => [item.id,r(item.label)]), row?.specialtyId,row ? 'disabled' : '')) +
    (me.admin || row ? '' : `<p class="small muted">${h(t('An administrator must assign a specialty to its department first.'))}</p>`) +
    wardChoice() + staffPicker('cv-members','Team members',people,row?.memberIds || [],{multiple:true,required:true}) + pick('Supervisor',doctors,row?.supervisorId);
  if (kind === 'rotation') form = pick('Staff member', people.filter(item => !team.memberIds.includes(item.id)));
  if (kind === 'consultDuty') form = `<div class="field-grid">${field('Duty title', `<input id="cv-title" maxlength="80" placeholder="${team ? r(team.name) : ''}" value="${h(row?.title || '')}"/>`)}${field('Duty phone',`<input type="tel" id="cv-phone" maxlength="25" value="${h(row?.phone || '')}"/>`)}</div>` +
    field('Consultations from',searchableSelect('cv-source','Consultations from',sources(),row?.source || 'all')) +
    field('Routing',select('cv-mode','Routing',[['person',h(t('Individual consultant'))],['shared',h(t('Team queue'))],['dispatch',h(t('Coordinator'))],['vacant',h(t('Unfilled'))]],row?.coordinatorId ? 'dispatch' : row?.vacant ? 'vacant' : row && !row.userId ? 'shared' : 'person')) +
    `<p class="small muted">${h(t('Team queue: every team member sees the request and one accepts it. Coordinator: one person assigns each request.'))}</p>` +
    pick('Consultant',members(),row?.userId,false) + staffPicker('cv-dispatch','Coordinator',app.state.demoUsers.filter(eligibleCoordinator),row?.coordinatorId) +
    `<div class="choice-list">${[1,2,3,4,5,6,0].map(day => check('day',day,row ? row.days.includes(day) : day >= 1 && day <= 5,h(t(days[day])))).join('')}</div>
    <div class="field-grid">${field('Daily start',`<input type="time" id="cv-from" value="${h(row?.from || '')}"/>`)}${field('Daily end',`<input type="time" id="cv-until" value="${h(row?.until || '')}"/>`)}</div>`;
  let coverDuties;
  if (kind === 'cover') {
    coverDuties = coverDate || row ? [duty] : rows.filter(item => item.kind === 'consultDuty' && item.userId === duty.userId && item.unitId === unit.id && canCover(rows.find(t => t.id === item.teamId)));
    const choice = item => [r(item.title || rows.find(t => t.id === item.teamId).name), sourceName(item),
      item.days.length === 7 ? h(t('Every day')) : item.days.map(day => h(t(days[day]))).join(', '),
      item.from ? item.from + '–' + item.until : h(t('All day'))].join(' · ');
    form = `<strong>${name(duty.userId)}</strong><div id="cover-picker"></div>` +
      coverDuties.map(item => check('duty',item.id,item.id === duty.id,choice(item))).join('') +
      `<p class="small muted">${h(t('Open requests follow cover. Accepted consultations need handover.'))} <span id="cover-count"></span></p>` +
      `<p class="small muted">${h(t('To cover a whole day, end at 00:00 on the next day.'))}</p>`;
  }
  app.openDialog(titles[kind], `<form id="coverage-form" class="stack">${form}${kind === 'consultTeam' ? '' : period}${errorBox()}</form>`, footer('coverage-form','Save'), team ? [team.name, referralSpecialties.find(item => item.id === team.specialtyId)?.label].filter(Boolean).join(' · ') : 'Consultation coverage');
  const dialog = app.dialog;
  if (kind === 'cover') {
    const sync = () => {
      const ids = [...dialog.querySelectorAll('[name="duty"]:checked')].map(node => node.value);
      const selected = coverDuties.filter(d => ids.includes(d.id));
      const affected = app.state.referrals.filter(item => ids.includes(item.routing?.dutyId) && item.routing.intendedId === duty.userId && ['Requested','Accepted'].includes(item.status));
      let from, until;
      try { from = app.readInputTime('#cv-start'); until = app.readInputTime('#cv-end'); } catch { return; }
      const eligible = people.filter(person => person.id !== duty.userId && selected.length && selected.every(d =>
        (d.source !== 'onCall' || person.role === 'doctor') && teamMembers(rows.find(t => t.id === d.teamId),rows,from).includes(person.id)) &&
        !rows.some(a => a.kind === 'absence' && a.userId === person.id && Date.parse(a.start) < Date.parse(until) && Date.parse(a.end) > Date.parse(from)));
      const previous = staffPickerValues(dialog,'cv-person')[0] || row?.replacementId;
      dialog.querySelector('#cover-picker').innerHTML = pick('Substitute',eligible,previous || null);
      dialog.querySelector('#cover-count').textContent = [t('Open requests'),affected.filter(item => item.status === 'Requested').length,t('Accepted'),affected.filter(item => item.status === 'Accepted').length].join(' · ');
    };
    dialog.querySelector('#coverage-form').addEventListener('change', event => { if (event.target.matches('[name="duty"],#cv-start,#cv-end')) sync(); });
    sync();
  }
  if (kind === 'consultDuty') {
    const mode = dialog.querySelector('#cv-mode');
    const sync = () => {
      dialog.querySelector('[data-staff-picker="cv-person"]').hidden = mode.value !== 'person';
      dialog.querySelector('[data-staff-picker="cv-dispatch"]').hidden = mode.value !== 'dispatch';
    };
    mode.addEventListener('change',sync);
    sync();
  }
  dialog.querySelector('#coverage-form').addEventListener('submit', event => {
    event.preventDefault();
    const value = id => dialog.querySelector('#cv-' + id).value;
    const selected = key => [...dialog.querySelectorAll(`[name="${key}"]:checked`)].map(input => input.value);
    const userId = staffPickerValues(dialog,'cv-person')[0] || null;
    try {
      let body = { kind, unitId: unit.id, ...(row ? {id:row.id,expectedVersion:row.version} : {}) };
      if (kind !== 'consultTeam') Object.assign(body, { start: app.readInputTime('#cv-start'), end: app.readInputTime('#cv-end') || null });
      if (kind === 'leadership') Object.assign(body, { userId, wardId:value('ward') || null, acting:!!selected('acting').length });
      if (kind === 'consultTeam') Object.assign(body, { name:value('name'), specialtyId:value('specialty'), wardId:value('ward') || null, memberIds:staffPickerValues(dialog,'cv-members'), supervisorId:userId });
      if (kind === 'rotation') Object.assign(body, { teamId:team.id, userId });
      if (kind === 'consultDuty') {
        const mode = value('mode'), coordinatorId = staffPickerValues(dialog,'cv-dispatch')[0];
        if (mode === 'person' && !userId || mode === 'dispatch' && !coordinatorId) throw new Error('Choose a consultant or coordinator.');
        Object.assign(body, { teamId:team.id, source:value('source'), title:value('title'), phone:value('phone'), vacant:mode === 'vacant',
          coordinatorId:mode === 'dispatch' ? coordinatorId : null, userId:mode === 'person' ? userId : null, days:selected('day').map(Number), from:value('from'), until:value('until') });
      }
      if (kind === 'cover') body = { entries:selected('duty').map(dutyId => ({ ...body, dutyId, userId:duty.userId, replacementId:userId })) };
      app.saveChange('teamwork/coverage', body, 'Consultation coverage saved.', {errorId:'dialog-error'});
    } catch (error) { showError(error); }
  });
}
export function installCoverage(app) {
  document.addEventListener('click', event => {
    const target = event.target.closest('[data-coverage],[data-coverage-view]');
    if (!target) return;
    if (target.dataset.coverage) {
      if (target.dataset.coverDate) app.state.teamworkUi.unitId = app.state.teamwork.coverage.find(row => row.id === target.dataset.parent).unitId;
      return editor(app,target.dataset);
    }
    const ui = app.state.teamworkUi;
    ui.tab = 'roster';
    if (target.dataset.coverUnit) ui.unitId = target.dataset.coverUnit;
    ui.coverage = target.dataset.coverageView === 'coverage';
    if (!ui.coverage && ui.unitId === 'emergency') ui.unitId = 'medicine';
    app.render();
  });
}
