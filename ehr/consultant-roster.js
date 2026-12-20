import { t, localeTag } from './i18n.js';
import { getDemoNow, tallinnDate, tallinnMinute, addDays } from './model.js';
import { h, r, icon, viewTabs, pageHeading, field, searchableSelect, footer, errorBox } from './views.js';
import { staffPicker, staffPickerValues } from './staff-search.js';
import { calendarNavigation, handleCalendarNavigation } from './scheduling.js';
import { installTableScroll } from './table-scroll.js';
import { referralSpecialties, referralRecipients } from './referrals.js';
import { coverageView, sourceName } from './coverage-view.js';
import { eligibleConsultant, eligibleCoordinator, leader, dutyWindow, onDuty, teamMembers, absent, dutyDate, scheduledDuty, substituteFor } from './consultation-coverage.js';

const ui = app => app.state.consultantsUi ||= { page:'month', date:tallinnDate(getDemoNow()), specialty:'', scope:app.state.currentUser?.wardId === 'ed' ? 'ed' : '' };
const rowsOf = app => [...app.state.teamwork.coverage, ...app.state.teamwork.absences];
const manager = (app, duty) => app.state.currentUser.admin || app.state.currentUser.headOf === duty.unitId;
const nameOf = (app,id) => h(app.state.demoUsers.find(person => person.id === id)?.name || '—');
const roleName = (duty, rows) => r(duty.title || rows.find(row => row.id === duty.teamId)?.name || duty.specialtyId);
function hours(duty,window) {
  const start = window ? tallinnMinute(window.start).slice(-5) : duty.from;
  const end = window ? tallinnMinute(window.end).slice(-5) : duty.until;
  return start === end ? '24/7' : start + '–' + end;
}
const activeTeam = (app,rows,team,now) => teamMembers(team,rows,now).filter(id => !absent(rows,id,now) && eligibleConsultant(app.state.demoUsers.find(person => person.id === id)));


// One physical column per named position. Several weekly patterns can fill it.
function columnsFor(duties) {
  const groups = new Map();
  for (const duty of duties) {
    const key = JSON.stringify([duty.teamId,duty.source,duty.title || duty.id]);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(duty);
  }
  return [...groups.values()];
}
function contactDetails(app,rows,duty,date,instant,monthly) {
  const line = scheduledDuty(duty, rows, date), team = rows.find(row => row.id === line.teamId);
  const override = substituteFor(line,line.userId,rows,instant);
  const eligible = activeTeam(app,rows,team,instant);
  const userId = eligible.includes(override) ? override : line.userId;
  const coordinator = app.state.demoUsers.find(person => person.id === line.coordinatorId);
  const recipients = line.coordinatorId ? eligibleCoordinator(coordinator) && !absent(rows,line.coordinatorId,instant) ? [line.coordinatorId] : []
    : line.vacant ? [] : userId ? eligible.filter(id => id === userId) : eligible;
  const names = recipients.map(id => nameOf(app,id)).join(', ');
  const mode = line.coordinatorId ? t('Coordinator') : line.vacant ? '' : !userId ? t('Team queue') : override === userId ? t('Substitute') : '';
  const phone = line.phone && recipients.length ? `<b class="consult-phone">${h(line.phone)}</b>` : '';
  const person = names || `<span class="badge amber">${h(t(line.vacant ? 'Unfilled' : 'Unavailable'))}</span>`;
  const canCover = manager(app,line) || team.wardId && leader(rows,team.unitId,team.wardId) === app.state.currentUser.id;
  const cover = canCover && line.userId && !override && (!monthly || !manager(app,line) && line.slot || absent(rows,line.userId,instant))
    ? `<button class="text-button" data-coverage="cover" data-parent="${h(line.id)}" data-cover-date="${date}">${h(t('Assign substitute'))}</button>` : '';
  return {line,person,phone,mode,cover};
}
function monthCell(app,rows,duty,date,instant,window) {
  const {line,person,phone,mode,cover} = contactDetails(app,rows,duty,date,instant,true);
  const info = `<span>${person}</span><small>${phone} ${h(hours(line,window))}${mode ? ' · ' + h(mode) : ''}</small>`;
  return !line.coordinatorId && manager(app,line)
    ? `<button class="consult-cell" data-duty-date="${date}" data-duty-id="${h(line.id)}">${info}</button>${cover}`
    : `<div class="consult-cell">${info}${cover}</div>`;
}
function onDutyTable(app,rows,duties,now) {
  if (!duties.length) return '';
  const headers = ['Duty title','Consultant','Duty phone','Time','Consultations from'];
  const body = duties.map(duty => {
    const {line,person,phone,mode,cover} = contactDetails(app,rows,duty,dutyDate(duty,now),now,false);
    return `<tr>
      <th scope="row">${roleName(duty,rows)}</th>
      <td class="consult-person">${person}${mode ? `<small>${h(mode)}</small>` : ''}${cover}</td>
      <td class="consult-number">${phone || '—'}</td>
      <td class="consult-hours">${h(hours(line))}</td>
      <td class="consult-source">${sourceName(duty)}</td>
    </tr>`;
  }).join('');
  return `<div class="table-scroll consult-live"><table aria-label="${h(t('On duty now'))}">
    <thead><tr>${headers.map(label => `<th scope="col">${h(t(label))}</th>`).join('')}</tr></thead>
    <tbody>${body}</tbody></table></div>`;
}
function monthGrid(app, rows, duties, date, now) {
  const start = date.slice(0,7) + '-01', today = tallinnDate(now);
  const formatter = new Intl.DateTimeFormat(localeTag(), {timeZone:'Europe/Tallinn',weekday:'short',day:'2-digit'});
  const dates = Array.from({length:31},(_,i) => addDays(start,i)).filter(day => day.slice(0,7) === start.slice(0,7));
  const columns = columnsFor(duties);
  const header = columns.map(([duty]) => `<th scope="col">${roleName(duty,rows)}<small>${sourceName(duty)}</small></th>`).join('');
  const body = dates.map(day => {
    const weekend = [0,6].includes(new Date(day).getUTCDay());
    const cells = columns.map(column => {
      const shifts = column.filter(duty => duty.days.includes(new Date(day).getUTCDay())).map(duty => {
        let window;
        try { window = dutyWindow(duty,day); } catch { return `<span class="badge amber">${h(t('Check clock change'))}</span>`; }
        if (!window) return '';
        const at = window.start;
        const live = onDuty(duty,now) && dutyDate(duty,now) === day;
        return monthCell(app,rows,duty,day,live ? now : at,window);
      }).join('');
      return `<td>${shifts || '—'}</td>`;
    }).join('');
    return `<tr class="${day === today ? 'consult-today' : weekend ? 'consult-weekend' : ''}"><th scope="row">${h(formatter.format(new Date(day)))}</th>${cells}</tr>`;
  }).join('');
  const month = new Intl.DateTimeFormat(localeTag(), {month:'long',year:'numeric',timeZone:'Europe/Tallinn'}).format(new Date(start));
  return `<input type="range" class="table-scrollbar" min="0" value="0" aria-label="${h(t('Scroll through duties'))}" title="${h(t('Drag or use Shift + mouse wheel'))}"><div class="table-scroll consult-grid" data-month="${start}" data-keep-scroll="consult-grid:${start}" tabindex="0"><table><thead><tr><th scope="col">${h(month)}</th>${header}</tr></thead><tbody>${body}</tbody></table></div>`;
}
export function consultantRoster(app) {
  const view = ui(app), rows = rowsOf(app), now = view.page === 'now' && view.at || getDemoNow();
  const teams = rows.filter(row => row.kind === 'consultTeam');
  const tabs = [['month','Month','calendar'],['now','On duty now','dutyPhone'],['settings','Consultation coverage','people']];
  const heading = pageHeading(h(t('Hospital consultants')), viewTabs('roster-tab', tabs, view.page, 'Hospital consultants'), `<button class="secondary-button" data-action="refresh-worklist">${h(t('Refresh'))}</button>`);
  if (view.page === 'settings') return heading + coverageView(app);
  const duties = rows.filter(row => row.kind === 'consultDuty' && (!view.specialty || view.specialty === row.specialtyId)
    && (!view.scope || ['all','onCall'].includes(row.source) || (view.scope === 'ed') === ['emergency','ward:ed','unit:emergency'].includes(row.source)));
  const options = [['',h(t('All specialties'))], ...referralSpecialties.filter(item => teams.some(team => team.specialtyId === item.id)).map(item => [item.id,r(item.label)])];
  const scopes = [['','All'],['ed','Emergency department'],['wards','Wards']];
  const filter = `<div class="row wrap consult-filters">${view.page === 'month' ? calendarNavigation({prefix:'consult-roster',date:view.date,range:'month',ranges:[]}) : app.timeField('consult-at','Time',now)}
    ${field(view.page === 'month' ? 'Specialty' : '',searchableSelect('consult-specialty','Specialty',options,view.specialty))}
    <div class="segmented wrap">${scopes.map(([id,label]) => `<button data-roster-scope="${id}" aria-pressed="${view.scope === id}">${h(t(label))}</button>`).join('')}</div></div>`;
  const active = duties.filter(duty => onDuty(duty,now));
  const live = active.filter(duty => {
    const wardDefault = !['ward:ed','unit:emergency'].includes(duty.source) &&
      (duty.source === 'inpatient' || duty.source.startsWith('ward:') || duty.source.startsWith('unit:'));
    return !wardDefault || !active.some(other => other.specialtyId === duty.specialtyId && other.source === 'wardCall');
  });
  const body = view.page === 'month' && duties.length ? monthGrid(app,rows,duties,view.date,now)
    : onDutyTable(app,rows,live,now);
  if (view.page === 'month') queueMicrotask(() => {
    const grid = document.querySelector('.consult-grid');
    if (grid && !grid.dataset.scrollReady) { grid.dataset.scrollReady = '1'; installTableScroll(grid, {onResize:syncRosterHeader}); syncRosterHeader(); }
  });
  // SIM13 1R1: a service with nobody on duty now (e.g. cardiology at night) takes requests through its doctors; name them.
  const unrostered = view.page === 'now' ? referralSpecialties.filter(item => !rows.some(row => row.kind === 'consultDuty' && row.specialtyId === item.id && onDuty(row, now)) && (!view.specialty || view.specialty === item.id)) : [];
  const others = unrostered.length ? `<p class="small muted">${h(t('No on-call duty; consultation requests go to the service doctors'))}: ${unrostered.map(item => `${r(item.label)} (${referralRecipients({ targetType: 'specialty', targetId: item.id }).map(id => nameOf(app, id)).join(', ')})`).join(' · ')}</p>` : '';
  return heading + `<section class="panel consultant-roster">${filter}${body || `<p class="muted">${h(t('No matching duties.'))}</p>`}${others}</section>`;
}
function slotEditor(app, dutyId, date) {
  const rows = rowsOf(app), duty = rows.find(row => row.id === dutyId);
  if (!duty || !manager(app,duty)) return;
  const line = scheduledDuty(duty,rows,date), team = rows.find(row => row.id === duty.teamId);
  const at = dutyWindow(duty,date).start, members = activeTeam(app,rows,team,at);
  const candidates = app.state.demoUsers.filter(person => members.includes(person.id) && (duty.source !== 'onCall' || person.role === 'doctor'));
  const other = rows.filter(row => row.kind === 'consultDuty' && row.id !== duty.id && onDuty(row,at)).map(row => scheduledDuty(row,rows,dutyDate(row,at)));
  const summary = `<strong>${roleName(duty,rows)} · ${app.stamp(at)} · ${hours(duty,dutyWindow(duty,date))}</strong>`;
  app.openDialog('Duty assignment',`<form id="consult-slot" class="stack">${summary}
    ${staffPicker('slot-person','Consultant',candidates,line.userId)}${field('Duty phone',`<input type="tel" id="slot-phone" maxlength="25" value="${h(line.phone || '')}"/>`)}
    <label class="check-row"><input id="slot-open" type="checkbox"/>${h(t('Mark as unfilled'))}</label>
    <div id="slot-conflict" class="small"></div>${errorBox()}</form>`,footer('consult-slot','Save',line.slot && !line.slot.restore ? `<button class="secondary-button" data-restore-duty>${h(t('Restore recurring duty'))}</button>` : ''),'Hospital consultants');
  const dialog = app.dialog;
  const selected = () => staffPickerValues(dialog,'slot-person')[0];
  if (line.userId && !line.coordinatorId) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary-button';
    button.textContent = t('Assign substitute');
    Object.assign(button.dataset,{coverage:'cover',parent:duty.id,coverDate:date});
    dialog.querySelector('#consult-slot').append(button);
  }
  const warn = () => {
    const concurrent = other.filter(row => selected() && row.userId === selected());
    dialog.querySelector('#slot-conflict').innerHTML = concurrent.length ? h(t('Also on duty')) + ' · ' + concurrent.map(row => roleName(row,rows)).join(', ') : '';
  };
  dialog.querySelector('#slot-person').addEventListener('change',warn);
  warn();
  const save = restore => {
    const vacant = dialog.querySelector('#slot-open').checked;
    if (!restore && !vacant && !selected()) {
      const field = dialog.querySelector('#slot-person-search');
      field.setCustomValidity(t('Choose an available consultation team member.'));
      field.reportValidity();
      field.addEventListener('input', () => field.setCustomValidity(''), { once:true });
      return;
    }
    app.saveChange('teamwork/coverage',{kind:'consultSlot',unitId:duty.unitId,date,dutyId,
      ...(line.slot ? {id:line.slot.id,expectedVersion:line.slot.version} : {}), restore, userId:vacant ? null : selected() || null, phone:dialog.querySelector('#slot-phone').value},'Consultation coverage saved.',{errorId:'dialog-error'});
  };
  dialog.querySelector('[data-restore-duty]')?.addEventListener('click',() => save(true));
  dialog.querySelector('#consult-slot').addEventListener('submit', event => { event.preventDefault(); save(false); });
}
// The page scrolls the month, so pin the date header below the sticky scrollbar.
function syncRosterHeader() {
  const grid = document.querySelector('.consult-grid');
  if (grid) grid.style.setProperty('--consult-head-top', Math.max(0, grid.previousElementSibling.offsetHeight - grid.getBoundingClientRect().top) + 'px');
}
export function installConsultantRoster(app) {
  globalThis.addEventListener?.('scroll', syncRosterHeader, {passive:true});
  const navigate = event => handleCalendarNavigation(event,'consult-roster', ({date}) => { ui(app).date = date; app.render(); });
  document.addEventListener('change',event => {
    if (navigate(event)) return;
    if (event.target.id === 'consult-specialty') { ui(app).specialty = event.target.value; app.render(); }
    // Leave the field before redrawing so its blur handlers don't run inside the redraw.
    if (event.target.id === 'consult-at') { try { ui(app).at = app.readInputTime('#consult-at') || null; } catch { return; } event.target.blur(); app.render(); }
  });
  document.addEventListener('click',event => {
    if (navigate(event)) return;
    const target = event.target.closest('[data-roster-tab],[data-roster-scope],[data-duty-date]');
    if (!target) return;
    if (target.dataset.dutyDate) return slotEditor(app,target.dataset.dutyId,target.dataset.dutyDate);
    if (target.dataset.rosterTab) Object.assign(ui(app), {page:target.dataset.rosterTab, at:null});
    else ui(app).scope = target.dataset.rosterScope;
    app.render();
    if (target.dataset.rosterTab === 'now') app.refreshConsultants();
  });
}
