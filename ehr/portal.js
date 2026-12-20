// Patient-facing demo. Drafts stay in memory and are cleared on sign-out.
import { medicationFrequency } from './medication-frequency.js';
import { mountAvailabilityPicker } from './portal-availability.js';
import { installButtonTooltips } from './button-tooltips.js';
import { t, getLanguage, setLanguage, applyDefaultLanguage, localeTag, recordText, LANGUAGES } from './i18n.js';
import { addDays, patientRecords, emptyListText, tallinnDate, tallinnTimeToISO, tallinnMinute, setDemoClock, getDemoNow, homePending, homeStartText } from './model.js';
import { measurementText, measurementFieldLabels, selfMeasurements, privacyRequestTypes } from './interop.js';
import { homeMeasurements } from './home-measurements.js';
import { formatDateTimeInput, parseDateTimeInput, parseDateInput, formatDateInput } from './date-input.js';
import { documentTitles, documentParts } from './discharge.js';
import { noteNarrative } from './anamnesis.js';
import { roleLabels } from './permissions.js';
import { accessReasons, accessActionLabel, accessTimeCell, documentCountText } from './access-log.js';
import { installRichTextEditors } from './rich-text-editor.js';
import { installSearchSelects } from './search-select.js';
import { patientLabel } from './patient-search.js';
import { searchableSelect, field, addButton, richText, h, r, decimal, decimalInput, icon, installDateInputs, inputValue, badge, resultNumber } from './views.js';

const root = document.querySelector('#portal');
const privacy = document.querySelector('#portal-privacy');
installRichTextEditors({ root });
installSearchSelects([root]);
installDateInputs();
installButtonTooltips();
const roleNames = { ...roleLabels, parent: 'Parent' };
const tabs = [['overview', 'Overview', 'sidebar'], ['appointments', 'Appointments', 'calendar'], ['health', 'My health', 'care'], ['messages', 'Messages', 'note'], ['measurements', 'Home measurements', 'chart'], ['questionnaires', 'Questionnaires', 'clipboard'], ['profile', 'My details', 'people'], ['consents', 'Consents', 'settings'], ['access', 'Use of my data', 'idCard']];
// A parent's view of a child shows only these sections; sending a message is the only change (P6, V2).
const childTabs = ['appointments', 'health', 'messages', 'profile'];
const viewPath = (childId = state.childId) => childId ? 'children/' + encodeURIComponent(childId) : 'me';
const readTab = () => tabs.some(([id]) => id === location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
const signInMethods = [['smart-id', 'Smart-ID', 'smartId'], ['mobile-id', 'Mobile-ID', 'mobileId'], ['id-card', 'ID-card', 'idCard']];
const state = { view: null, childId: null, tab: readTab(), health: 'all', measurement: 'weight', error: null, notice: null, drafts: {}, signIn: { method: null, personalCode: '', phone: '', challenge: null } };
const editedForms = new Set();
let sessionId = history.state?.portalSession || null, sessionGeneration = 0, acting = false;
const format = (value, options) => value && Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat(localeTag(), { timeZone: 'Europe/Tallinn', ...options }).format(new Date(value)) : '—';
const stamp = value => format(value, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const day = value => format(value, { day: 'numeric', month: 'short', year: 'numeric' });
const num = value => typeof value === 'number' ? new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 2, useGrouping: false }).format(value) : h(value);
const now = view => Date.parse(view.now || new Date().toISOString());
const upcoming = view => view.appointments.filter(item => item.status === 'Booked' && Date.parse(item.start) > now(view)).toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
const pending = view => view.questionnaires.filter(item => item.status === 'Assigned');
const initials = name => name.split(' ').map(part => part[0]).slice(0, 2).join('');
const link = (tab, label, extra = '') => `<button type="button" class="portal-link" data-tab="${tab}" ${extra}>${h(t(label))}<span aria-hidden="true">↗</span></button>`;
const section = (title, body, actions = '', className = '') => `<section class="panel ${className}"><div class="panel-header"><h2>${h(t(title))}</h2>${actions}</div><div class="panel-body">${body}</div></section>`;
const empty = (text, symbol = 'clipboard') => `<div class="portal-empty">${icon(symbol)}<p>${h(t(text))}</p></div>`;
const languages = () => `<div class="portal-languages" aria-label="${h(t('Language'))}">${LANGUAGES.map(item => `<button type="button" data-language="${item.code}" lang="${item.code}" aria-pressed="${item.code === getLanguage()}">${h(item.label)}</button>`).join('')}</div>`;
const formKey = form => form?.id || form?.dataset.cancel || form?.dataset.questionnaire || '';
const controlKey = control => `${formKey(control.form)}:${control.id || control.name || control.dataset.value}:${control.type === 'radio' ? control.value : ''}`;
function saveDrafts() {
  for (const form of root.querySelectorAll('[data-reservation-form="request"]')) {
    if (editedForms.has(form.id)) state.drafts[form.id + ':windows'] = [...form.querySelectorAll('[data-window]')].map(group => +group.dataset.window);
  }
  for (const control of root.querySelectorAll('input,textarea,select')) {
    if (control.form && !editedForms.has(formKey(control.form))) continue;
    state.drafts[controlKey(control)] = { value: control.value, checked: control.checked };
  }
}
function restoreDrafts() {
  for (const control of root.querySelectorAll('input,textarea,select')) {
    const saved = state.drafts[controlKey(control)];
    if (!saved) continue;
    control.value = saved.value;
    if ('checked' in control) control.checked = saved.checked;
    if (control.matches('textarea[data-rich-text]')) control.dispatchEvent(new Event('input', { bubbles: true }));
  }
}
async function call(path, body, expected = sessionId, signal) {
  let response;
  const headers = { 'Content-Type': 'application/json' };
  if (expected) headers['X-EHIS-Session'] = expected;
  try { response = await fetch('/api/ehr/portal/' + path, { method: body === undefined ? 'GET' : 'POST', cache: 'no-store', headers, signal, ...(body === undefined ? {} : { body: JSON.stringify(body) }), ...(path === 'logout' ? { keepalive: true } : {}) }); }
  catch { throw new Error('The local demo server could not be reached. Your changes have not been saved.'); }
  const data = await response.json().catch(() => ({ error: 'The demo backend is unavailable. Restart the local server and try again.' }));
  if (!response.ok) throw Object.assign(new Error(data.error || 'The change could not be saved.'), { status: response.status, code: data.code });
  return data;
}
function reportError(error) {
  state.error = error.message;
  if (sessionId && (error.status === 401 || error.status === 403 || error.code === 'session_changed')) return endSession();
  const box = root.querySelector('#portal-error');
  box.textContent = t(state.error); box.hidden = false; box.scrollIntoView({ block: 'center' });
}
async function act(path, body, notice, form) {
  if (acting || root.hidden) return;
  const generation = sessionGeneration;
  acting = true; saveDrafts();
  const controls = [...root.querySelectorAll('button,input,select,textarea')].map(control => [control, control.disabled]);
  for (const [control] of controls) control.disabled = true;
  root.setAttribute('aria-busy', 'true');
  try {
    const result = await call(path, body);
    if (generation !== sessionGeneration) return;
    if (path.startsWith('session/') && result.demo) { state.signIn.challenge = result; state.error = null; render(); root.querySelector('[data-phone-confirm]')?.focus(); return; }
    if (path.startsWith('session/')) {
      resetPatient();
      sessionId = result.sessionId;
      history.replaceState({ portalSession: sessionId }, '', location.pathname + location.search);
      signal('login', sessionId);
    } else if (form) {
      editedForms.delete(formKey(form));
      for (const key of Object.keys(state.drafts)) if (key.startsWith(formKey(form) + ':')) delete state.drafts[key];
    }
    if (!accept(result)) return endSession();
    setDemoClock({ mode: result.clockMode, now: result.now });
    state.view = result;
    state.error = null; state.notice = notice; render();
    root.querySelector(notice ? '#portal-notice' : '#portal-main')?.focus({ preventScroll: true });
  } catch (error) { if (generation !== sessionGeneration) return; if (path.startsWith('session/')) clearSignInChallenge(); reportError(error); }
  finally {
    if (generation === sessionGeneration) {
      for (const [control, disabled] of controls) control.disabled = disabled;
      root.removeAttribute('aria-busy'); acting = false;
    }
  }
}

function signIn() {
  const featured = patientRecords.slice(0, 3);
  const { method, personalCode, phone, challenge } = state.signIn;
  const methodName = signInMethods.find(([id]) => id === method)?.[1];
  const fields = !method ? '' : method === 'id-card' ? `<p class="small muted">${h(t('Insert your ID-card into the reader. Choose a demo certificate to simulate card detection.'))}</p><label class="field">${h(t('Demo ID-card certificate'))}<select data-searchable id="portal-certificate" required><option value="">${h(t('Choose a patient certificate'))}</option>${patientRecords.map(({ patient }) => `<option value="${h(patient.personalCode)}" ${personalCode === patient.personalCode ? 'selected' : ''}>${h(patientLabel(patient))}</option>`).join('')}</select></label>` : `<label class="field" for="portal-code">${h(t('Personal identification code'))}<input id="portal-code" value="${h(personalCode)}" inputmode="numeric" pattern="[0-9]{11}" maxlength="11" autocomplete="off" required placeholder="${h(t('Enter an 11-digit demo code'))}" aria-describedby="portal-demo-help"/></label>${method === 'mobile-id' ? `<label class="field">${h(t('Mobile-ID phone number'))}<input id="portal-phone" type="tel" value="${h(phone)}" autocomplete="tel" placeholder="+372…" maxlength="16" pattern="\\+[0-9]{7,15}" required/></label>` : ''}`;
  const patientButton = record => `<button type="button" class="portal-patient-choice" data-code="${h(record.patient.personalCode)}" data-searchable="${h((record.patient.name + ' ' + record.patient.personalCode).toLowerCase())}"><span class="portal-avatar">${h(initials(record.patient.name))}</span><span><strong>${h(record.patient.name)}</strong><small>${h(record.patient.personalCode)}</small></span><span class="portal-choice-arrow" aria-hidden="true">↗</span></button>`;
  return `<div class="portal-login"><div class="portal-login-story"><a class="portal-brand" href="./"><span class="portal-brand-mark">${icon('care')}</span><span>EHIS<span class="portal-brand-sub">${h(t('Patient portal'))}</span></span></a><div class="portal-login-copy"><div class="portal-kicker">${h(t('YOUR HEALTH. YOUR SPACE.'))}</div><h1>${h(t('A little closer to better care.'))}</h1><p>${h(t('Your appointments, health records and care team. Together in one place.'))}</p><div class="portal-login-features">${[['calendar', 'Keep track of your care'], ['care', 'Understand your health records'], ['note', 'Stay connected to your care team']].map(([symbol, text]) => `<div>${icon(symbol)}<span>${h(t(text))}</span></div>`).join('')}</div></div><p class="portal-login-foot">${h(t('EHIS · Estonian Health Information System'))}</p></div>
    <main class="portal-login-form" id="portal-main" tabindex="-1"><div class="portal-login-top">${badge('Demo', 'teal')}${languages()}</div><div class="portal-sign-in"><div class="portal-kicker">${h(t('WELCOME TO YOUR PORTAL'))}</div><h2>${h(t('Let’s get you signed in'))}</h2><p class="muted">${h(t('Sign in with your electronic ID. Select a demo patient to explore the local prototype.'))}</p>
    <form id="portal-sign-in" class="stack"><div class="signin-methods portal-signin-methods" role="group" aria-label="${h(t('Sign-in method'))}">${signInMethods.map(([id, label, symbol]) => `<button type="button" class="signin-method" data-signin-method="${id}" aria-pressed="${method === id}" aria-controls="portal-signin-fields">${icon(symbol)}<span>${h(t(label))}</span></button>`).join('')}</div><div id="portal-signin-fields" class="stack" ${method ? '' : 'hidden'}>${fields}</div><div id="portal-challenge" class="stack" ${challenge ? '' : 'hidden'}>${challenge ? `<p class="feedback" role="status">${h(t('Verification code: {code}', { code: challenge.verificationCode }))}</p><p class="small muted">${h(t('Demo: compare this code on your phone, then confirm. No real phone request is sent.'))}</p><button type="button" class="primary-button" data-phone-confirm>${h(t('Confirm on phone (demo)'))}${icon('check')}</button><button type="button" class="text-button" data-signin-restart>${h(t('Start again'))}</button>` : ''}</div><button class="primary-button" id="portal-signin-submit" type="submit" ${method && !challenge ? '' : 'hidden'}>${h(methodName ? t('Continue with {method}', { method: t(methodName) }) : t('Sign in'))}<span aria-hidden="true">→</span></button></form>
    <p id="portal-error" class="dialog-error" role="alert" ${state.error ? '' : 'hidden'}>${h(t(state.error || ''))}</p><div class="portal-divider"><span>${h(t('or choose a demo patient'))}</span></div><div class="portal-patient-choices">${featured.map(patientButton).join('')}</div>
    <details class="portal-patient-picker"><summary>${h(t('Find another demo patient'))}</summary><label class="field">${h(t('Search demo patients'))}<input type="search" id="portal-patient-search" placeholder="${h(t('Name or identification code'))}"/></label><div class="portal-patient-results">${patientRecords.map(patientButton).join('')}</div><p class="small muted" id="portal-patient-empty" hidden>${h(t('This list contains sample patients only. For a newly registered patient, sign in with their identification code.'))}</p></details>
    <div class="portal-demo-note" id="portal-demo-help">${icon('idCard')}<p>${h(t('No real electronic ID request is sent. All patients are fictional.'))}</p></div></div></main></div>`;
}

function clearSignInChallenge() {
  state.signIn.challenge = null;
  const box = root.querySelector('#portal-challenge');
  if (box) { box.hidden = true; box.innerHTML = ''; }
  const submit = root.querySelector('#portal-signin-submit');
  if (submit) submit.hidden = !state.signIn.method;
}
function submitSignIn(confirm = false) {
  const { method, personalCode, phone, challenge } = state.signIn;
  if (!method || acting) return;
  if (challenge && !confirm) { root.querySelector('[data-phone-confirm]')?.focus(); return; }
  if (!root.querySelector('#portal-sign-in').reportValidity()) return;
  const body = { personalCode: personalCode.trim() };
  if (method === 'mobile-id') body.phone = phone.trim();
  if (confirm && challenge) Object.assign(body, { challengeId: challenge.challengeId, verificationCode: challenge.verificationCode, confirmed: true });
  return act('session/' + method, body, null);
}

const reservationDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const reservationDate = date => day(date + 'T12:00Z');
function reservationWindow(w, index) {
  const input = (label, key, type) => field(label, `<input type="${type}" name="${key}-${index}" data-part="${key}" value="${h(w[key])}" required/>`);
  return `<fieldset class="reservation-window stack" data-window="${index}"><legend>${h(t('Suitable times'))}</legend>
    <div class="field-grid">${input('From date', 'from', 'date')}${input('To date', 'to', 'date')}${input('From time', 'after', 'time')}${input('Until time', 'before', 'time')}</div>
    <div class="portal-row">${reservationDays.map((name, i) => `<label class="check-row"><input type="checkbox" name="day-${index}-${i}" value="${i + 1}" ${w.days.includes(i + 1) ? 'checked' : ''}/>${h(t(name))}</label>`).join('')}</div>
    ${index ? `<button type="button" class="text-button" data-remove-window>${h(t('Remove time window'))}</button>` : ''}</fieldset>`;
}
function preferredLocation(id, rooms, selected, imaging) {
  const title = imaging ? 'Performing hospital' : 'Dialysis location';
  const options = rooms.map(room => [room, r(room)]);
  return field(title, searchableSelect(id, title, options, selected, 'name="location"'));
}
function reservationActions(item, view) {
  const flags = item.reservation;
  if (!flags) return '';
  const row = flags.request, id = h(item.id), reported = row?.status === 'Reported';
  const base = `data-booking="${id}" data-version="${item.version}" data-revision="${row?.revision || 0}"`;
  const button = (action, label) => `<button type="button" class="secondary-button" data-reservation="${action}" ${base}>${h(t(label))}</button>`;
  const current = !row ? '' : `<div class="reservation-status stack">${reported ? h(t('The clinic has been informed. Your booking is still in place.')) : `
    <strong>${h(t(row.offer ? 'New time offered' : 'Looking for a suitable time'))}</strong>
    ${row.location ? r(row.location) : ''}
    ${row.windows.map(w => `<span>${reservationDate(w.from)} – ${reservationDate(w.to)} · ${w.days.map(n => h(t(reservationDays[n - 1]))).join(', ')} · ${w.after}–${w.before}</span>`).join('')}
    ${row.offer ? `<strong>${stamp(row.offer)}</strong>${h(t('Accept by {time}', { time: stamp(row.until) }))}` : h(t('Request expires {time}', { time: stamp(row.expires) }))}
    ${h(t(row.auto ? 'Automatic move enabled' : 'Ask me before moving'))}`}
    <div class="portal-row">${row.offer ? button('accept', 'Accept new time') : ''}${button('withdraw', reported ? 'Withdraw report' : 'Withdraw request')}</div></div>`;
  const today = tallinnDate(view.now);
  const bookedDay = tallinnDate(item.start);
  const monday = addDays(bookedDay, 1 - (new Date(bookedDay).getUTCDay() || 7));
  const multiple = flags.locations && (!item.hospitalId || flags.locations.length > 1 || !flags.locations.includes(item.room));
  const from = flags.locations && monday > today ? monday : today;
  const windows = row?.windows || [{ from, to: flags.existingWeek ? addDays(monday, 6) : addDays(from, 28), after: item.clinic === 'Dialysis' ? '07:00' : '08:00', before: '17:00', days: [1,2,3,4,5,6,7] }];
  const weekHint = flags.existingWeek ? `<p>${h(t('Choose any available dialysis station in the booked week.'))} ${reservationDate(monday)} – ${reservationDate(addDays(monday, 6))}</p>` : '';
  const formId = 'preferences-' + id + '-' + item.version + '-' + (row?.revision || 0);
  const indexes = state.drafts[formId + ':windows'] ?? windows.map((_, index) => index);
  const edit = !flags.canMove || reported ? '' : `
    <details class="reservation-editor" data-times="${id}" data-from="${today}" data-first="${from}"><summary>${icon('edit')}${h(t(multiple ? 'Change time or location' : 'Change time'))}${icon('chevronDown')}</summary>
      <form class="stack" id="move-${id}" data-reservation-form="move" ${base}>
        ${weekHint}
        <div class="portal-row" ${flags.existingWeek ? 'hidden' : ''}>${field('From date', `<input type="date" name="from" min="${today}" max="${addDays(today, 365)}" value="${from}" required/>`)}
        <button type="button" class="secondary-button" data-search-times>${h(t('Find times'))}</button></div>
        <div data-times-list aria-live="polite"></div></form></details>
    <details class="reservation-editor" ${editedForms.has(formId) ? 'open' : ''}><summary>${row ? icon('edit') : ''}${h(t(row ? 'Edit request' : 'Request a new time'))}${icon('chevronDown')}</summary>
      <form class="stack" id="${formId}" data-reservation-form="request" ${base}>
      <p>${h(t('Your current booking stays in place until a replacement is confirmed.'))}</p>
      ${weekHint}${multiple ? preferredLocation('preferred-station-' + id, flags.locations, row?.location || item.room, item.hospitalId) : ''}
      ${multiple && item.hospitalId ? `<p>${h(t('If you choose another hospital, your order will be sent there when the move is confirmed.'))}</p>` : ''}
      <div class="stack" data-windows>${indexes.map(i => reservationWindow(windows[i] || windows[0], i)).join('')}</div>
      ${addButton('Add time window', 'data-add-window' + (indexes.length >= 5 ? ' disabled' : ''))}
      ${field('Minimum notice (hours)', `<input type="number" name="notice" min="0" max="2160" required value="${row?.notice ?? flags.move}"/>`)}
      <p>${h(t(flags.working ? 'Clinic minimum in working hours · direct {move}, automatic {auto}' : 'Clinic minimum in hours · direct {move}, automatic {auto}', { move: flags.move, auto: flags.automatic }))}</p>
      ${flags.canAuto ? `<label class="check-row"><input type="checkbox" name="auto" ${row?.auto ? 'checked' : ''}/>${h(t('Automatically move my appointment to a matching time'))}</label>
      ${flags.canExchange ? `<label class="check-row"><input type="checkbox" name="exchange" ${row?.exchange ? 'checked' : ''} ${!row?.auto ? 'disabled' : ''}/>${h(t('Allow anonymous exchanges with other patients'))}</label>` : ''}` : ''}
      <p class="muted">${h(t('Without automatic moves, check the portal for offers and accept before the deadline.'))}</p>
      <button class="primary-button" type="submit">${h(t(row ? 'Save changes' : 'Submit request'))}</button></form></details>`;
  const cancel = flags.canCancel;
  const label = cancel ? 'Cancel the appointment' : 'Report inability to attend';
  return `${current}<div class="portal-appointment-actions">
    ${item.confirmed || item.study || reported ? '' : `<button class="primary-button" data-confirm="${id}" data-version="${item.version}">${icon('check')}${h(t('Confirm appointment'))}</button>`}
    ${edit}${reported ? '' : `<details class="portal-cancel"><summary>${h(t(label))}</summary>
    <form class="stack" ${cancel ? 'data-cancel="' + id + '"' : 'data-reservation-form="report" id="report-' + id + '"'} ${base}>
      <p>${h(t(cancel ? (item.study ? 'This releases your time. The examination order stays open.' : 'This releases your appointment.') : 'Online cancellation has closed. The clinic will review your report.'))}</p>
      <label class="field">${h(t(cancel ? 'Cancellation reason' : 'Reason'))}<input name="reason" required maxlength="200"/></label>
      <button class="secondary-button" type="submit">${h(t(label))}</button></form></details>`}
    <button class="text-button" data-calendar="${id}">${icon('calendar')}${h(t('Add to calendar'))}</button></div>
    ${reported ? '' : `<p>${h(flags.canMove ? t('Change by {time}', { time: stamp(flags.moveBy) }) + ' · ' : '')}${h(cancel ? t('Cancel by {time}', { time: stamp(flags.cancelBy) }) : t('Contact the clinic for changes.'))}</p>`}`;
}

function reservationNotices(view) {
  const labels = { Resolved: 'Request resolved.', Moved: 'Appointment moved', Cancelled: 'Appointment cancelled', Offered: 'New time offered', Expired: 'Request expired. Your original time is unchanged.', Closed: 'Request closed after a booking change.' };
  const notices = view.reservationNotices;
  if (!notices?.length || view.child) return '';
  return `<details class="reservation-status"><summary>${h(t(labels[notices[0].event]))} · ${r(notices[0].label)} · ${stamp(notices[0].start || notices[0].previous)}</summary>
    ${notices.map(n => `<p>${stamp(n.at)} · ${h(t(labels[n.event]))} · ${r(n.label)} · ${stamp(n.previous)}${n.start ? ' → ' + stamp(n.start) : ''} · ${r(n.clinic)} ${r(n.room || '')}${n.instructions && n.start ? '<br/>' + h(n.instructions) : ''}</p>`).join('')}</details>`;
}

async function loadReservationTimes(details, from) {
  const list = details.querySelector('[data-times-list]');
  const token = ++timeSearch;
  list.dataset.search = token;
  list.textContent = t('Loading…');
  try {
    const data = await call('appointments/' + encodeURIComponent(details.dataset.times) + '/slots?from=' + encodeURIComponent(from));
    if (!details.isConnected || token !== Number(list.dataset.search)) return;
    const dateInput = details.querySelector('[name="from"]');
    if (dateInput.matches('[data-calendar-date]')) dateInput.value = formatDateInput(data.from);
    else dateInput.value = data.from;
    const current = state.view.appointments.find(item => item.id === details.dataset.times);
    details.dataset.first = data.from;
    if (current?.reservation.locations) {
      const fixed = current.reservation.existingWeek, today = details.dataset.from;
      const previous = addDays(data.from, -7), next = addDays(data.from, 14);
      const booked = tallinnDate(current.start);
      const sunday = addDays(booked, 7 - (new Date(booked).getUTCDay() || 7));
      return mountAvailabilityPicker(list, { slots: data.slots, from: data.from, current, through: fixed ? sunday : data.to,
        previous: !fixed && data.from > today && (previous < today ? today : previous),
        next: !fixed && next <= addDays(today, 365) && next });
    }
    const groups = Map.groupBy(data.slots, slot => tallinnDate(slot.start));
    list.innerHTML = `<div class="stack"><div class="portal-row">${[-14, 14].map(n => {
      const next = addDays(data.from, n), today = details.dataset.from;
      return `<button class="text-button" type="button" data-time-page="${next < today ? today : next}" ${(n < 0 && data.from <= today) || next > addDays(today, 365) ? 'disabled' : ''}>${h(t(n < 0 ? 'Previous two weeks' : 'Next two weeks'))}</button>`;
    }).join('')}</div>
    <strong>${reservationDate(data.from)} – ${reservationDate(data.to)}</strong>
    ${groups.size ? [...groups].map(([day, slots]) => `<div><strong>${reservationDate(day)}</strong><div class="portal-row reservation-times">${slots.map(slot => `<label><input type="radio" name="slot" required value="${h(JSON.stringify(slot))}"/><span>${format(slot.start, { hour: '2-digit', minute: '2-digit', hour12: false })}${slot.room ? ' · ' + r(slot.room) : ''}</span></label>`).join('')}</div></div>`).join('') + `<button class="primary-button" type="submit">${h(t('Confirm new time'))}</button>` : h(t('No suitable times. Try another period or request a new time.'))}</div>`;
  } catch (error) { if (details.isConnected) { list.textContent = ''; reportError(error); } }
}
let timeSearch = 0;
root.addEventListener('toggle', event => {
  const details = event.target;
  if (details.open && details.dataset.times) loadReservationTimes(details, details.dataset.first);
}, true);
root.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const form = button.form;
  if (button.dataset.reservation) {
    const { booking, version, revision, reservation } = button.dataset;
    return act('appointments/' + encodeURIComponent(booking) + '/' + reservation, { expectedVersion: +version, revision: +revision }, reservation === 'accept' ? 'Appointment moved.' : 'Request withdrawn.');
  }
  if (button.matches('[data-search-times],[data-time-page]')) {
    const from = button.dataset.timePage || inputValue(form.elements.from);
    if (from) loadReservationTimes(form.closest('details'), from);
  }
  if (button.matches('[data-add-window],[data-remove-window]')) {
    const group = form.querySelector('[data-windows]');
    if (button.hasAttribute('data-remove-window')) button.closest('fieldset').remove();
    else {
      const first = group.querySelector('fieldset');
      const read = key => inputValue(first.querySelector('[data-part="' + key + '"]'));
      const index = [1,2,3,4].find(n => !group.querySelector('[data-window="' + n + '"]'));
      if (index) group.insertAdjacentHTML('beforeend', reservationWindow({ from: read('from'), to: read('to'), after: read('after'), before: read('before'), days: [1,2,3,4,5] }, index));
    }
    form.querySelector('[data-add-window]').disabled = group.children.length >= 5;
    editedForms.add(form.id);
  }
});
root.addEventListener('change', event => {
  const form = event.target.form;
  if (form?.dataset.reservationForm === 'request' && form.elements.exchange) {
    form.elements.exchange.disabled = !form.elements.auto.checked;
    if (!form.elements.auto.checked) form.elements.exchange.checked = false;
  }
});
function submitReservation(form) {
  const { booking, version, revision, reservationForm: action } = form.dataset;
  const body = { expectedVersion: +version };
  if (action === 'report') body.reason = form.elements.reason.value;
  if (action === 'move') {
    const chosen = form.querySelector('[name="slot"]:checked');
    if (!chosen) return loadReservationTimes(form.closest('details'), inputValue(form.elements.from));
    Object.assign(body, JSON.parse(chosen.value));
  }
  if (action === 'request') {
    body.revision = +revision;
    if (form.elements.location) body.location = form.elements.location.value;
    body.auto = !!form.elements.auto?.checked;
    body.exchange = !!form.elements.exchange?.checked;
    body.notice = Number(form.elements.notice.value);
    body.windows = [...form.querySelectorAll('[data-window]')].map(group => ({
      ...Object.fromEntries([...group.querySelectorAll('[data-part]')].map(input => [input.dataset.part, inputValue(input)])),
      days: [...group.querySelectorAll('input:checked')].map(input => +input.value),
    }));
  }
  return act('appointments/' + encodeURIComponent(booking) + '/' + action, body, { report: 'Report sent to the clinic.', request: 'Request saved.', move: 'Appointment moved.' }[action], form);
}

function appointmentCard(item, view, compact = false) {
  const future = upcoming(view).some(row => row.id === item.id);
  // A booked time that has passed without being checked in says so, rather than still looking booked.
  const status = item.status === 'Booked' && !future ? 'Attendance not recorded' : item.status, video = item.visitType === 'Virtual visit';
  return `<article class="portal-appointment"><div class="portal-date-tile"><strong>${format(item.start, { day: '2-digit' })}</strong><span>${format(item.start, { month: 'short' })}</span></div><div class="portal-appointment-body"><div class="portal-row"><h3>${r(item.clinic === 'Dialysis' ? 'Haemodialysis' : item.visitType)}</h3>${badge(status, status === 'Booked' ? 'teal' : 'neutral')}${item.confirmed && future ? badge('Confirmed', 'teal') : ''}</div><p>${icon('clock')}${stamp(item.start)}</p>${item.doctor ? `<p>${icon('people')}${h(item.doctor)}</p>` : ''}${video ? `<p>${icon('location')}${h(t('Video visit: open this appointment on your phone or computer at the booked time. Your doctor joins you here; if the connection fails, the clinic calls you.'))}</p>` : `<p>${icon('location')}${r(item.clinic)}${item.room ? ` · ${r(item.room)}` : ''}${item.scanner ? ' · ' + r(item.scanner) : ''}${!item.hospitalId && (item.clinic !== 'Dialysis' || ['Dialysis station 1', 'Dialysis station 2'].includes(item.room)) ? ' · ' + h(t('Taara Regional Hospital')) : ''}</p>`}${!compact && future ? `${item.instructions ? `<div class="portal-message-info">${icon('clipboard')}<div><strong>${h(t('How to prepare'))}</strong><p>${h(item.instructions)}</p></div></div>` : ''}<p>${icon('clipboard')}${h(t(video ? 'Have your list of medicines and your home measurements at hand.' : 'Bring your ID card, your list of medicines and your home measurements.'))}</p>` : ''}
    ${!compact && future && !view.child ? reservationActions(item, view) : ''}</div></article>`;
}
function overview(view) {
  const appointments = upcoming(view), forms = pending(view), latest = view.measurements.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1), message = view.messages.at(-1);
  const current = view.encounters.find(item => item.status === 'Active'), latestSummary = view.documents.toSorted((a, b) => Date.parse(b.signedAt) - Date.parse(a.signedAt))[0];
  return `<section class="portal-welcome"><div><div class="portal-kicker">${h(t('YOUR HEALTH AT A GLANCE'))}</div><h2>${h(t('Hello, {name}', { name: view.patient.name.split(' ')[0] }))}<span class="portal-welcome-dot">.</span></h2><p>${h(t('A good place to keep up with your care.'))}</p><button class="primary-button" data-tab="health">${h(t('View my health record'))}<span aria-hidden="true">→</span></button></div><div class="portal-welcome-art" aria-hidden="true"><div class="portal-art-ring"></div><div class="portal-art-card">${icon('care')}<span>EHIS</span><i></i><i></i></div><span class="portal-art-check">${icon('check')}</span></div></section>
    ${reservationNotices(view)}<div class="portal-stats">${[[appointments.length, 'Upcoming appointments', 'appointments', 'calendar'], [view.results.length, 'Latest test results', 'health', 'lab'], [forms.length, 'Questionnaires to complete', 'questionnaires', 'clipboard'], [view.measurements.length, 'Home measurements', 'measurements', 'chart']].map(([count, label, target, symbol]) => `<button class="portal-stat" data-tab="${target}" ${symbol === 'lab' ? 'data-health="results"' : ''}><span class="portal-stat-icon">${icon(symbol)}</span><strong>${count}</strong><span>${h(t(label))}</span><span class="portal-stat-arrow" aria-hidden="true">↗</span></button>`).join('')}</div>
    <div class="portal-dashboard-grid"><div class="stack">${section('Your next appointment', appointments.length ? appointmentCard(appointments[0], view, true) : empty('No upcoming appointments. Your booked visits will appear here.', 'calendar'), link('appointments', 'View appointments'))}
    ${section('Your care', `<div class="portal-care-summary">${icon('care')}<div><strong>${current ? r(current.label) : h(t('Your health record is ready'))}</strong><p class="small muted">${current ? r(current.location || '') : h(t('Visits, medicines, results and reports from your care.'))}</p>${current ? plannedDischarge(current) : ''}</div></div>${view.patient.allergies.length ? `<div class="portal-allergy ${view.patient.allergies.every(item => item === emptyListText.allergies) ? 'portal-allergy-none' : ''}"><strong>${h(t('Allergies'))}</strong><span>${view.patient.allergies.map(r).join(' · ')}</span></div>` : ''}<div class="portal-summary-links">${latestSummary ? link('health', 'Latest discharge summary', `data-health="reports" data-document="${h(latestSummary.id)}"`) : ''}${link('health', 'Medicines', 'data-health="medicines"')}${link('health', 'Visits and hospital stays', 'data-health="visits"')}${link('health', 'Reports and documents', 'data-health="reports"')}</div>`)}</div>
    <div class="stack">${section('Keep in touch', message ? `<div class="portal-message-preview"><span class="portal-avatar">${message.from === 'patient' ? h(initials(view.patient.name)) : icon('people')}</span><div><strong>${h(message.from === 'patient' ? t('You') : message.author)}</strong><p class="small muted">${stamp(message.at)}</p>${richText(message.text)}</div></div>` : `<p class="portal-card-intro">${h(t('Have a question about your care? Send your care team a message.'))}</p>`, link('messages', 'Open messages'))}
    ${section('A little check-in', forms.length ? `<div class="portal-task-callout">${badge('To complete', 'amber')}<h3>${h(t(view.questionnaireCatalogue.find(item => item.id === forms[0].questionnaireId)?.label || 'Questionnaires'))}</h3><p class="small muted">${h(t('Your care team would like to hear how you are doing.'))}</p>${link('questionnaires', 'Complete questionnaire')}</div>` : latest ? `<p class="small muted">${h(t(latest.source === 'demoCGM' ? 'Sensor glucose (demo CGM)' : 'Last home measurement'))} · ${stamp(latest.at)}</p><p class="portal-latest-value">${shownMeasurement(selfMeasurements.find(type => type.id === latest.type), latest.values)}</p>${link('measurements', 'Record a measurement')}` : `<p class="portal-card-intro">${h(t('Keep a record of your blood pressure, glucose or weight between visits.'))}</p>${link('measurements', 'Record a measurement')}`)}</div></div>
    ${section('Reminders', view.reminders.length ? `<ul class="portal-record-list">${view.reminders.map(item => `<li>${icon('calendar')}<div><strong>${r(item.text)}</strong><p class="small muted">${stamp(item.at)}</p>${item.email ? `<p class="small muted">${h(t('E-mail reminder to {email} (demo, not sent)', { email: item.email }))}</p>` : ''}</div></li>`).join('')}</ul>` : `<div class="portal-row muted">${icon('check')}<p>${h(t(view.consents.reminders ? 'You’re all caught up. No upcoming reminders.' : 'Reminders are switched off in your consents.'))}</p>${!view.consents.reminders ? link('consents', 'Manage consents') : ''}</div>`)}`;
}
function appointments(view) {
  const future = upcoming(view), previous = view.appointments.filter(item => !future.includes(item)).toSorted((a, b) => Date.parse(b.start) - Date.parse(a.start));
  const holidays = (view.holidays || []).length ? `<div class="portal-message-info">${icon('calendar')}<p>${(view.holidays || []).map(item => h(t('Public holiday {date}: {name}.', { date: day(item.date + 'T12:00:00Z'), name: t(item.name) }))).join(' ')} ${h(t(dialysisPatient(view) ? 'Clinics are closed on public holidays; dialysis sessions take place as booked.' : 'Clinics are closed on public holidays.'))}</p></div>` : '';
  return reservationNotices(view) + holidays + section('Upcoming appointments', future.length ? future.map(item => appointmentCard(item, view)).join('') : empty('No upcoming appointments. Your booked visits will appear here.', 'calendar'))
    + dialysisBookings(view) + section('Past and cancelled appointments', previous.length ? previous.map(item => appointmentCard(item, view)).join('') : empty('No past or cancelled appointments.', 'calendar'));
}
function dialysisBookings(view) {
  const dialysis = view.dialysis;
  if (!dialysis?.permissions.length || view.child) return '';
  return section('Book dialysis session', `<div class="stack"><ul class="portal-record-list">${dialysis.permissions.map(permission => `<li><div><strong>${h(t('Up to {count} dialysis sessions per week', { count: permission.sessionsPerWeek }))}</strong><p class="small muted">${day(permission.from)} – ${day(permission.to)} · ${h(permission.author)}</p>${permission.note ? `<p>${h(permission.note)}</p>` : ''}</div></li>`).join('')}</ul><p class="small muted">${h(t('The limit applies Monday to Sunday across all dialysis locations.'))}</p><form id="portal-dialysis-dates" class="row wrap"><label class="field">${h(t('From date'))}<input type="date" id="portal-dialysis-from" value="${h(dialysis.from)}" min="${tallinnDate(view.now)}" required/></label><button class="secondary-button" type="submit">${h(t('Find dialysis sessions'))}</button></form><p class="small muted">${day(dialysis.from)} – ${day(dialysis.through)}</p>${dialysis.slots.length ? `<form id="portal-dialysis-booking" class="stack"></form>` : empty('No dialysis sessions available in this period within your permission and weekly limit.', 'calendar')}</div>`);
}
function resultTable(rows) {
  return `<div class="table-scroll"><table class="portal-results"><thead><tr>${['Test', 'Result', 'Normal range', 'Time'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${rows.map(item => {
    const low = item.reference && item.value < item.reference[0], high = item.reference && item.value > item.reference[1];
    const label = item.testId.startsWith('cdiff-') ? 'C. difficile · ' + t(item.label) : recordText(item.label);
    return `<tr data-searchable="${h(label.toLowerCase())}"><th scope="row">${h(label)}</th><td><strong class="${low || high ? 'portal-abnormal' : ''}">${typeof item.value === 'number' ? h(item.censored || '') + resultNumber(item.value, item.decimals, num) : h(item.testId.startsWith('elhr-') ? item.value : t(item.value))}</strong> <span class="small muted">${h(item.unit)}</span>${low || high ? `<span class="portal-result-flag">${h(t(low ? 'Below range' : 'Above range'))} ${low ? '↓' : '↑'}</span>` : ''}</td><td>${item.reference ? `${num(item.reference[0])}–${num(item.reference[1])}` : '—'} <span class="small muted">${h(item.unit)}</span></td><td>${stamp(item.time)}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
// Update the visible badge when a live clock crosses the scheduled first dose without resetting search or focus.
let medicineTimer;
function refreshStartBadges() {
  clearTimeout(medicineTimer);
  if (state.view?.clockMode !== 'live') return;
  let next = Infinity;
  for (const tag of root.querySelectorAll('[data-medicine-start]')) {
    const delay = Date.parse(tag.dataset.medicineStart) - Date.parse(getDemoNow());
    if (delay > 0) next = Math.min(next, delay);
    else tag.outerHTML = tag.hasAttribute('data-provider-dose') ? badge('Given by your care team', 'amber') : badge('Taking', 'teal');
  }
  if (Number.isFinite(next)) medicineTimer = setTimeout(refreshStartBadges, Math.min(next, 86400000));
}

function health(view) {
  const categories = [['all', 'All records'], ['visits', 'Visits'], ['medicines', 'Medicines'], ['results', 'Test results'], ['reports', 'Reports and documents']];
  const recordList = (items, renderItem, emptyText) => items.length ? `<ul class="portal-record-list">${items.map(item => `<li data-searchable="${h(Object.values(item).filter(value => typeof value === 'string').flatMap(value => [value, recordText(value)]).join(' ').toLowerCase())}">${renderItem(item)}</li>`).join('')}</ul>` : empty(emptyText);
  const medicines = items => recordList(items, item => {
    const pending = homePending(item);
    const status = item.ended ? 'Course finished' : item.hold || (pending ? 'Not yet started' : item.givenElsewhere ? 'Given by your care team' : item.status === 'Active' ? 'Given in hospital' : item.status === 'Not yet started' ? 'Taking' : item.status);
    const tone = item.ended ? 'neutral' : item.hold || pending || item.status === 'Paused' || item.givenElsewhere ? 'amber' : 'teal';
    const marker = pending && !item.hold && !item.ended && view.clockMode === 'live'
      ? `<span data-medicine-start="${h(tallinnTimeToISO(item.from + 'T' + (item.fromTime || '00:00')))}"${item.givenElsewhere ? ' data-provider-dose' : ''}>${badge(status, tone)}</span>`
      : badge(status, tone);
    return `${icon('pill')}<div class="portal-record-content"><div class="portal-row"><strong>${r(item.name)}</strong>${marker}${item.change ? badge(item.change === 'new' ? 'New' : 'Changed', 'amber') : ''}</div>${item.changeReason ? `<p class="small">${h(item.changeReason)}</p>` : ''}<p>${r(item.dose)}${item.route ? ` · ${r(item.route)}` : ''} · ${h(medicationFrequency(item))}${item.timing ? ` · ${h(item.timing)}` : ''}</p>${item.from && !item.hold ? `<p class="small"><strong>${h(t('First day: {date}', { date: homeStartText(item, day(item.from + 'T12:00:00Z')) }))}</strong></p>` : ''}${item.until ? `<p class="small"><strong>${h(t('Last day: {date}', { date: day(item.until + 'T12:00:00Z') }))}</strong></p>` : ''}${item.indication ? `<p class="small muted">${r(item.indication)}</p>` : ''}</div>`;
  }, 'No current medicines.');
  const groups = [
    ['visits', section('Visits and hospital stays', recordList(view.encounters.toSorted((a, b) => Date.parse(b.start) - Date.parse(a.start)), item => `${icon('bed')}<div class="portal-record-content"><div class="portal-row"><strong>${r(item.label)}</strong>${badge(visitStatus(item, view), item.status === 'Active' ? 'teal' : 'neutral')}</div><p class="small muted">${day(item.start)}${item.end ? ` – ${day(item.end)}` : ''} · ${r(item.location || '')}</p>${plannedDischarge(item)}</div>`, 'No visits recorded.'))],
    // Coded diagnoses and the health conditions recorded in the patient's details (e.g. a history entered at the first visit).
    ['visits', section('Diagnoses', recordList([...view.diagnoses, ...(view.patient.conditions || []).filter(item => item !== emptyListText.conditions).map(name => ({ code: '', name: recordText(name), nameEt: recordText(name) }))], item => { const name = getLanguage() === 'et' ? item.nameEt : item.name, lay = getLanguage() === 'et' ? item.layEt : item.lay; return `${item.code ? `<span class="portal-code">${h(item.code)}</span>` : ''}<div><strong>${h(lay || name)}</strong>${lay ? `<p class="small muted">${h(name)}</p>` : ''}</div>`; }, 'No active diagnoses.'))],
    // Medicines the dialysis unit or another care provider gives are listed apart, so they are not taken at home as well.
    ['medicines', section('Home medicines', medicines((view.homeMedications || []).filter(item => !item.givenElsewhere))) + ((view.homeMedications || []).some(item => item.givenElsewhere) ? section('Given by your care team (for example at dialysis), not taken at home', medicines(view.homeMedications.filter(item => item.givenElsewhere))) : '') + ((view.stoppedMedications || []).length ? section('Stopped during your last hospital stay', recordList(view.stoppedMedications, item => `${icon('pill')}<div class="portal-record-content"><div class="portal-row"><strong>${r(item.name)}</strong>${badge('Do not take any more', 'amber')}</div><p class="small muted">${day(item.end)}${item.reason ? ` · ${h(item.reason)}` : ''}</p></div>`, '')) : '')
      // SIM13 5P3: hospital medicines only while some are current (during a stay), never an empty list under the home medicines.
      + (view.medications.length ? section('Medicines recorded during care', medicines(view.medications)) : '')
      + section('Vaccinations', recordList(view.vaccinations || [], item => `${icon('pill')}<div><strong>${r(item.vaccine)}</strong><p class="small muted">${day(item.at)} · ${h(t('Dose no. {number}', { number: item.doseNumber }))}</p></div>`, 'No vaccinations recorded.'))],
    ['results', section('Latest test results', view.results.length ? `<p class="small muted portal-table-help">${h(t('Latest recorded value for each test. Reference ranges are provided with the record.'))}</p>${resultTable(view.results)}` : empty('No results.', 'lab'))],
    ['reports', (view.instructions?.length ? section('Instructions from your care team', recordList(view.instructions, item => `${icon('clipboard')}<div class="portal-record-content"><strong>${h(t('Patient instructions'))}</strong><p class="small muted">${day(item.time)} · ${h(item.author)}</p>${noteNarrative({ ...item, kind: 'patient-instructions', version: 1 })}</div>`, 'No instructions from your care team yet.')) : '')
      + (view.forms?.length ? section('Leaflets and certificates', recordList(view.forms, item => `${icon('clipboard')}<div class="portal-record-content"><strong>${r(item.label)}</strong><p class="small muted">${day(item.recordedAt)} · ${h(item.recordedBy)}</p>${item.paragraphs.map(text => `<p>${h(text)}</p>`).join('')}</div>`)) : '')
      + section('Discharge summaries', view.documents.length ? view.documents.map(doc => `<details class="portal-document" data-document="${h(doc.id)}" data-searchable="${h((t(documentTitles[doc.kind] || doc.kind) + ' ' + doc.author + ' ' + (doc.provider || '') + ' ' + Object.values(doc.sections).join(' ')).toLowerCase())}"><summary>${h(t(documentTitles[doc.kind] || doc.kind))}<span>${day(doc.signedAt)} · ${h(doc.provider || doc.author)}</span></summary>${documentParts(doc).map(([, label, html]) => `<div class="portal-document-section"><h3>${h(t(portalLabels[label] || label))}</h3>${html}</div>`).join('')}</details>`).join('') : empty('No signed discharge summaries.'))
      + section('Imaging', recordList(view.imaging, item => `${icon('imaging')}<div><strong>${r(item.title)}</strong><p class="small muted">${day(item.time)}</p>${richText(recordText(item.impression))}</div>`, 'No imaging reports.'))
      + section('Procedures', recordList(view.procedures || [], item => `${icon('clipboard')}<div><strong>${r(item.label)}</strong>${item.ncsp ? ` <span class="portal-code">${h(item.ncsp)}</span>` : ''}<p class="small muted">${day(item.date)} · ${h(item.signedBy)}</p>${richText(item.description)}${item.attachments.length ? `<p class="small muted">${h(t('Attached: {titles}', { titles: item.attachments.join(', ') }))}</p>` : ''}</div>`, 'No procedures.'))],
  ];
  // Plain-language explanations of words patients meet in their record.
  const glossary = `<details class="portal-document"><summary>${h(t('Words in your record explained'))}</summary><dl class="portal-details">${glossaryTerms.map(([term, text]) => `<div><dt>${h(t(term))}</dt><dd>${h(t(text))}</dd></div>`).join('')}</dl></details>`;
  groups.push(['all', section('Words in your record explained', glossary)]);
  return `<div class="portal-print-header"><h1>${h(t('My health'))}</h1><p>${h(view.patient.name)} · ${h(view.patient.personalCode)} · ${day(view.now)}</p></div><div class="portal-health-toolbar"><div class="segmented" aria-label="${h(t('Health record categories'))}">${categories.map(([id, label]) => `<button data-health="${id}" aria-pressed="${state.health === id}">${h(t(label))}</button>`).join('')}</div><label class="portal-search">${icon('search')}<input type="search" id="portal-health-search" aria-label="${h(t('Search health records'))}" placeholder="${h(t('Search health records'))}"/></label><button class="text-button" data-print>${h(t('Print health record'))}</button></div><div class="portal-health-sections">${groups.filter(([category]) => state.health === 'all' || category === state.health).map(([, body]) => body).join('')}</div><p class="portal-search-empty" id="portal-health-empty" hidden>${h(t('No matching records. Try another search.'))}</p>`;
}
// SIM14 5Pt5: staff headings with codes read in plain words in the portal.
const portalLabels = { 'Procedures (NCSP codes)': 'Procedures' };
// Patients read "ongoing" or "booked", not the record's "Active".
// SIM16 4e: the planned discharge of the current stay and, when recorded, where the patient goes.
const plannedDischarge = item => item.plannedDischarge ? `<p><strong>${h(t('Planned discharge'))}:</strong> ${stamp(item.plannedDischarge)}${item.destination ? ` · ${r(item.destination)}` : ''}${item.receiving ? ` · ${h(item.receiving)}` : ''}</p>` : '';
const visitStatus = (item, view) => item.status !== 'Active' ? item.status : Date.parse(item.start) > now(view) ? 'Booked' : 'Ongoing';
const glossaryTerms = [
  ['Haemodialysis', 'Cleaning the blood with a machine when the kidneys no longer do it, usually three times a week at a dialysis unit.'],
  ['Peritoneal dialysis', 'Dialysis at home: fluid is put into the belly through a tube (catheter), takes up waste, and is drained out again.'],
  ['Peritonitis', 'Infection of the lining of the belly. In peritoneal dialysis it makes the drained fluid cloudy.'],
  ['Sepsis', 'A serious reaction of the whole body to an infection. It needs urgent treatment in hospital.'],
  ['MRSA', 'A bacterium that common antibiotics do not kill. Staff use gloves and gowns (contact precautions) so it does not spread.'],
  ['Clostridioides difficile', 'A bowel infection that causes diarrhoea, often after antibiotics. Wash hands with soap and water.'],
  ['INR', 'A blood test showing how strongly warfarin thins the blood. Your warfarin dose is set by it.'],
  ['eGFR and creatinine', 'Blood tests showing how well the kidneys filter the blood. A lower eGFR means weaker kidneys.'],
  ['CRP', 'A blood test that rises with inflammation or infection.'],
  ['Discharge summary', 'The letter written when you leave hospital: what happened, your medicines and what to do next.'],
  ['Anamnesis', 'Your medical history: what you told the doctors and what was known before this illness.'],
  // SIM13 5P5: common heart and stroke abbreviations in discharge summaries.
  ['PCI', 'Percutaneous coronary intervention: a narrowed heart artery is opened with a small balloon through a thin tube, usually leaving a small mesh tube (stent).'],
  ['DAPT', 'Two medicines that stop blood platelets sticking together (for example aspirin and clopidogrel), usually taken for months after a stent.'],
  ['Troponin (hs-TnT)', 'A blood test that rises when the heart muscle is damaged, for example in a heart attack.'],
  ['NIHSS', 'A score of stroke symptoms such as speech, strength and vision; a higher score means a more severe stroke.'],
  ['Main and secondary diagnosis', 'The main diagnosis is the main reason for the treatment; secondary diagnoses are other conditions you have.'],
];
// Dialysis wording only for patients of the dialysis unit (a dialysis plan or a dialysis booking).
const dialysisPatient = view => Boolean(view.dialysis?.permissions?.length) || (view.appointments || []).some(item => item.clinic === 'Dialysis');
function messages(view) {
  return section('Your care team', `<div class="portal-message-info">${icon('people')}<p>${h(t('Ask a question or share an update with your care team. Messages are for non-urgent questions.'))} ${h(t(dialysisPatient(view) ? 'Your care team usually replies within 2 working days. If it is urgent, call your dialysis unit or ward, or the family doctor advice line 1220. In an emergency call 112.' : 'Your care team usually replies within 2 working days. Do not wait for a reply with an urgent problem: call your ward or clinic, or the family doctor advice line 1220. In an emergency call 112.'))}</p></div>${view.messages.length ? `<ol class="portal-thread">${view.messages.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).map(item => `<li class="${item.from === 'patient' ? 'patient' : 'staff'}"><div class="portal-row"><strong>${h(item.from === 'patient' && !view.child ? t('You') : item.author)}${item.to ? ` → ${h(item.to)}` : ''}</strong><time>${stamp(item.at)}</time></div>${richText(item.text)}</li>`).join('')}</ol>${view.messages.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1).from === 'patient' ? `<p class="small muted">${h(t('Sent. Waiting for a reply from your care team.'))}</p>` : ''}` : empty('No messages yet. Start a conversation with your care team.', 'note')}
    <form id="${view.child ? 'portal-message-for-' + h(view.childId) : 'portal-message'}" data-message-form class="stack">${(view.careTeam || []).length ? `<label class="field">${h(t('Send to'))}<span class="select-wrap"><select id="portal-message-to"><option value="">${h(t('Your care team'))}</option>${view.careTeam.map(person => `<option value="${h(person.id)}" ${person.id === state.messageTo ? 'selected' : ''}>${h(person.name)} · ${h(t(roleNames[person.role] || person.role))}</option>`).join('')}</select></span></label>` : ''}<label class="field">${h(t('Message to your care team'))}<textarea data-rich-text id="portal-message-text" rows="4" maxlength="2000" required placeholder="${h(t('Write your message here…'))}"></textarea></label><div class="portal-form-footer"><span class="small muted">${h(t('Up to 2,000 characters. Your draft stays here while you browse.'))}</span><button class="primary-button" type="submit">${h(t('Send message'))}<span aria-hidden="true">→</span></button></div></form>`);
}
const shownMeasurement = (type, values) => type ? measurementText(type, values, key => t(measurementFieldLabels[key]), num) : Object.values(values).map(num).join('/');
function measurements(view) {
  const types = view.selfMeasurements, selected = types.find(type => type.id === state.measurement) || types[0];
  const measuredAt = tallinnMinute(getDemoNow());
  const sync = selected.id === 'glucose' ? `<button type="button" class="secondary-button" data-sync-cgm>${icon('chart')}${h(t('Sync demo CGM (last hour)'))}</button>` : '';
  // Every kind is one press away (weight first: the reading dialysis patients take daily); readings taken earlier keep their own time.
  return `<div class="portal-measurement-grid">${section('Record a measurement', `<p class="portal-card-intro">${h(t('Add a reading taken at home to share it with your care team.'))}</p><form id="portal-measurement" class="stack"><div class="segmented" role="group" aria-label="${h(t('Measurement'))}">${types.map(type => `<button type="button" data-measurement="${type.id}" aria-pressed="${selected.id === type.id}">${h(t(type.label))}</button>`).join('')}</div><div class="portal-measurement-fields">${selected.fields.map(([key, min, max, unit]) => `<label class="field">${h(t(measurementFieldLabels[key]))}<span class="portal-unit-input"><input ${decimalInput} data-value="${key}" id="portal-value-${key}" required aria-describedby="portal-range-${key}"/><span>${h(unit || selected.unit)}</span></span><small class="muted" id="portal-range-${key}">${h(t('Accepted values: {min}–{max}', { min: num(min), max: num(max) }))}</small></label>`).join('')}</div><label class="field">${h(t('Measured at'))}<input type="text" data-calendar-datetime id="portal-measured-at" aria-label="${h(t('Measured at'))}" min="${tallinnMinute(Date.parse(getDemoNow()) - 30 * 86400000)}" max="${view.clockMode === 'live' ? measuredAt.slice(0, 10) + 'T23:59' : measuredAt}" value="${h(formatDateTimeInput(measuredAt))}" autocomplete="off" required/><small class="muted">${h(t('Change it for a reading taken earlier (up to 30 days).'))}</small></label><button class="primary-button" type="submit">${h(t('Save measurement'))}</button>${sync}</form>`)}
    ${section('Measurement history', view.measurements.length ? homeMeasurements(view.measurements, stamp) : empty('No home measurements. Your first reading will appear here.', 'chart'))}</div>`;
}
function questionnairesView(view) {
  return section('Questionnaires', view.questionnaires.length ? view.questionnaires.map(row => {
    const form = view.questionnaireCatalogue.find(item => item.id === row.questionnaireId);
    if (!form) return '';
    if (row.status === 'Completed') return `<article class="portal-questionnaire-complete"><div class="portal-row">${icon('check')}<h3>${h(t(form.label))}</h3>${badge('Completed', 'teal')}</div><p class="small muted">${stamp(row.completedAt)} · ${h(t('Score {score}', { score: row.score }))} · ${h(t(row.band))}</p></article>`;
    return `<form class="stack portal-questionnaire" data-questionnaire="${h(row.id)}"><div class="portal-row"><h3>${h(t(form.label))}</h3>${badge('To complete', 'amber')}</div><p class="muted small">${h(t('Answer each question, then send your answers to your care team.'))}</p>${form.items.map((item, index) => `<fieldset><legend><span class="portal-question-number">${index + 1}</span>${h(t(item))}</legend><div class="portal-question-options">${form.options.map((option, value) => `<label class="check-row"><input type="radio" name="q${index}" value="${value}" required/>${h(t(option))}</label>`).join('')}</div></fieldset>`).join('')}<button class="primary-button" type="submit">${h(t('Submit answers'))}${icon('check')}</button></form>`;
  }).join('') : empty('Your care team has not sent you any questionnaires.'));
}
function profile(view) {
  const patient = view.patient, contact = patient.contact, kin = contact.nextOfKin;
  const details = entries => `<dl class="portal-details">${entries.map(([label, value]) => `<div><dt>${h(t(label))}</dt><dd>${value ? h(value) : h(t('Not recorded'))}</dd></div>`).join('')}</dl>`;
  return `<div class="portal-dashboard-grid"><div class="stack">${section('Personal details', details([['Full name', patient.name], ['Personal identification code', patient.personalCode], ['Date of birth', day(patient.dob)]]))}${section('Allergies', patient.allergies.length ? `<ul class="portal-record-list">${patient.allergies.map(item => `<li>${icon('care')}<strong>${r(item)}</strong></li>`).join('')}</ul>` : empty('No allergies recorded.'))}</div><div class="stack">${section('Contact details', details([['E-mail', contact.email], ['Phone', contact.phone], ['Address', contact.address]]))}${section('Next of kin', kin ? details([['Name', kin.name], ['Relationship', recordText(kin.relation)], ['Phone', kin.phone]]) : empty('Not recorded'))}</div></div><p class="portal-footnote">${h(t('These details come from your health record. Contact your care team if something needs updating.'))} ${link('messages', 'Open messages')}</p>`;
}
function consents(view) {
  return section('Your choices', `<p class="portal-card-intro">${h(t('Review how your information is used and which reminders you receive. Save to apply your choices.'))}</p><form id="portal-consents" class="stack"><div class="portal-consent-list">${view.consentTypes.map(item => `<label class="portal-consent"><span><strong>${h(t(item.label))}</strong></span><input type="checkbox" name="${item.id}" ${view.consents[item.id] ? 'checked' : ''}/></label>`).join('')}</div><div class="portal-form-footer"><p class="small muted">${h(t('You can return here to change your choices at any time.'))}</p><button class="primary-button" type="submit">${h(t('Save choices'))}</button></div></form>`);
}
function access(view) {
  const requests = view.privacyRequests || [], states = { completed: 'Review completed', declined: 'Request declined' };
  const requestForm = `<form id="privacy-request" class="stack">
    <label class="field">${h(t('Request type'))}<select name="kind">${Object.entries(privacyRequestTypes).map(([id, label]) => `<option value="${id}">${h(t(label))}</option>`).join('')}</select></label>
    <label class="field">${h(t('Details (optional)'))}<textarea name="details" rows="2" maxlength="500" placeholder="${h(t('For example, which visit or access you mean'))}"></textarea></label>
    <div><button type="submit" class="primary-button">${h(t('Submit request'))}</button></div></form>
    ${requests.map(row => `<p>${stamp(row.requested)} · ${h(t(privacyRequestTypes[row.kind]))} · ${h(t(states[row.decision] || 'Awaiting review'))}${row.details ? `<br><span class="small muted">${h(row.details)}</span>` : ''}${row.outcome ? `<br>${h(row.outcome)}` : ''}</p>`).join('')}`;

  const sorted = view.access.toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
  const deliveries = sorted.filter(item => item.action === 'record.workspace');
  const activity = sorted.filter(item => item.action !== 'record.workspace');
  const table = items => `<div class="table-scroll"><table><thead><tr>${['Time', 'Staff member', 'Role', 'Ward', 'Reason'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${items.map(item => `<tr><td>${accessTimeCell(item.time, item.occurredAt, stamp)}</td><td><strong>${h(item.userName)}</strong></td><td>${h(t(roleNames[item.role] || item.role))}</td><td>${item.unit ? h(recordText(item.unit)) : ''}</td><td>${h([accessActionLabel(item.action, item.basis, item.declined), item.documentCount && documentCountText(item.documentCount), item.recipient && recordText(item.recipient), item.basis && item.basis !== 'Declined' && t(item.basis), item.reason ? t(accessReasons[item.reason] || item.reason) : item.treated && t('Earlier treatment')].filter(Boolean).join(' · '))}</td></tr>`).join('')}</tbody></table></div>`;
  const history = activity.length ? table(activity) : deliveries.length ? '' : empty('Nobody has opened your record in this demo yet.', 'idCard');
  const background = deliveries.length ? `<details><summary>${h(t('Staff workspace deliveries ({count})', { count: deliveries.length }))}</summary>${table(deliveries)}</details>` : '';
  return section('How your data is processed', `<p class="portal-card-intro">${h(t('The portal shows released information and recorded access events. Download a JSON copy here. Submit a request for staff review below. Use Messages to send additional details. Research is optional. Restricting optional processing stops new AI and research requests. Treatment records remain available for care.'))}</p>${link('consents', 'Manage consents')}<button type="button" data-download-copy>${h(t('Download portal data'))}</button>`)
    + section('Privacy requests', requestForm)
    + section('Who opened my record', history + background);
}

const descriptions = { overview: 'A clear view of your care, all in one place.', appointments: 'Keep track of your visits and manage upcoming appointments.', health: 'Your visits, medicines, test results and care documents.', messages: 'Stay connected to the people looking after you.', measurements: 'Small check-ins. A clearer picture of your health.', questionnaires: 'Let your care team know how you are feeling.', profile: 'Your personal and contact information, as recorded by your care team.', consents: 'Your information. Your choices.', access: 'See when and why your health record was opened.' };
function render() {
  clearTimeout(medicineTimer);
  document.documentElement.lang = getLanguage(); document.title = t('Patient portal') + ' · EHIS';
  if (!state.view) { root.innerHTML = signIn(); restoreDrafts(); filterSearch('portal-patient-search', '.portal-patient-results [data-searchable]', 'portal-patient-empty'); return; }
  const view = state.view, pages = { overview, appointments, health, messages, measurements, questionnaires: questionnairesView, profile, consents, access };
  const shown = view.child ? tabs.filter(([id]) => childTabs.includes(id)) : tabs, current = shown.find(([id]) => id === state.tab) || shown[0];
  // A parent switches between their own information and each child's (P6).
  const people = view.children?.length ? `<div class="segmented" role="group" aria-label="${h(t('Whose information'))}"><button data-portal-person="" aria-pressed="${!view.child}">${h(t('My information'))}</button>${view.children.map(child => `<button data-portal-person="${h(child.id)}" aria-pressed="${view.childId === child.id}">${h(t(child.proxy ? 'As proxy: {name}' : 'Child’s information: {name}', { name: child.name }))}</button>`).join('')}</div>` : '';
  root.innerHTML = `<a href="#portal-main" class="portal-skip" data-skip>${h(t('Skip to content'))}</a><div class="portal-workspace"><div class="portal-bars"><aside class="portal-sidebar"><a class="portal-brand" href="#overview"><span class="portal-brand-mark">${icon('care')}</span><span>EHIS<span class="portal-brand-sub">${h(t('Patient portal'))}</span></span></a><div class="portal-nav-label">${h(t('MY PORTAL'))}</div><nav class="portal-tabs" aria-label="${h(t('Portal sections'))}">${shown.map(([id, label, symbol], index) => `<button data-tab="${id}" aria-current="${current[0] === id ? 'page' : 'false'}" aria-pressed="${current[0] === id}" ${index === 6 ? 'class="portal-nav-separated"' : ''}>${icon(symbol)}<span>${h(t(label))}</span>${id === 'questionnaires' && pending(view).length ? `<span class="portal-nav-count">${pending(view).length}</span>` : ''}</button>`).join('')}</nav><div class="portal-sidebar-bottom"><div class="portal-demo-caption">${icon('idCard')}<span>${h(t('Fictional data. Real possibilities.'))}</span></div><button data-action="sign-out">${icon('key')}${h(t('Sign out'))}<span aria-hidden="true">↗</span></button></div></aside>
    <header class="portal-header"><div class="portal-breadcrumb">${h(t('Patient portal'))}<span aria-hidden="true">/</span><strong>${h(t(current[1]))}</strong></div><div class="portal-header-controls">${people}${badge('Demo', 'teal')}
      <button class="portal-user" type="button" popovertarget="portal-profile" aria-label="${h(t('Profile and settings') + ': ' + view.patient.name)}">
        <span class="portal-avatar">${h(initials(view.patient.name))}</span><span>${h(view.patient.name)}<small>${h(t('Profile and settings'))}</small></span>${icon('chevronDown')}
      </button>
      <div id="portal-profile" popover="auto">
        <button type="button" data-tab="profile">${icon('people')}${h(t('My details'))}</button>
        <div class="portal-profile-language"><span>${h(t('Language'))}</span>${languages()}</div>
      </div>
    </div></header></div>
    <main class="portal-main" id="portal-main" tabindex="-1"><div class="portal-page-heading"><div><h1>${h(t(current[1]))}</h1><p>${h(t(descriptions[current[0]]))}</p></div><span class="portal-today">${icon('calendar')}${day(view.now || new Date().toISOString())}</span></div><p id="portal-notice" class="feedback" role="status" tabindex="-1" ${state.notice ? '' : 'hidden'}>${icon('check')}${h(t(state.notice || ''))}</p><p id="portal-error" class="dialog-error" role="alert" ${state.error ? '' : 'hidden'}>${h(t(state.error || ''))}</p>${view.child ? `<p class="portal-card-intro" data-viewed-as>${h(t(view.children?.find(child => child.id === view.childId)?.proxy ? '{name}’s information, viewed as proxy' : '{name}’s information, viewed as parent', { name: view.patient.name }))}</p>` : ''}${pages[current[0]](view)}<footer class="portal-footer"><span>EHIS · ${h(t('Patient portal'))}</span><span>${h(t('Demo environment · Fictional patient data'))}</span></footer></main></div>`;
  if (current[0] === 'health') refreshStartBadges();
  const dialysisForm = root.querySelector('#portal-dialysis-booking');
  if (dialysisForm) mountAvailabilityPicker(dialysisForm, view.dialysis);
  restoreDrafts();
  for (const form of root.querySelectorAll('[data-reservation-form="request"]')) {
    if (form.elements.exchange) form.elements.exchange.disabled = !form.elements.auto.checked;
    for (const input of form.querySelectorAll('[data-part]')) {
      if (input.type === 'date' && !input.value && state.drafts[controlKey(input)]) input.value = parseDateInput(state.drafts[controlKey(input)].value) || '';
    }
  }
  filterSearch('portal-health-search', '.portal-health-sections [data-searchable]', 'portal-health-empty');
  const nav = root.querySelector('.portal-tabs'), active = nav.querySelector('[aria-current="page"]');
  if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
  if (nav.scrollHeight > nav.clientHeight) nav.scrollTop = active.offsetTop - (nav.clientHeight - active.offsetHeight) / 2;
}
function filterSearch(id, selector, emptyId) {
  const input = root.querySelector('#' + id); if (!input) return;
  const query = input.value.toLocaleLowerCase().trim(), rows = [...root.querySelectorAll(selector)];
  for (const row of rows) row.hidden = !row.dataset.searchable.toLocaleLowerCase().includes(query);
  if (id === 'portal-health-search') for (const panel of root.querySelectorAll('.portal-health-sections .panel')) panel.hidden = Boolean(query) && ![...panel.querySelectorAll('[data-searchable]')].some(row => !row.hidden);
  const empty = root.querySelector('#' + emptyId);
  if (empty) empty.hidden = !query || rows.some(row => !row.hidden);
}
async function navigate(tab, healthCategory) {
  if (healthCategory) state.health = healthCategory;
  if (location.hash !== '#' + tab) history.pushState({ portalSession: sessionId }, '', '#' + tab);
  await restore();
  root.querySelector('#portal-main')?.focus({ preventScroll: true }); window.scrollTo({ top: 0 });
}
function downloadCalendar(item) {
  const escape = value => String(value || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, char => '\\' + char);
  const date = value => new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//EHIS//Patient portal//EN', 'BEGIN:VEVENT', `UID:${escape(item.id)}@ehis.local`, `DTSTAMP:${date(new Date())}`, `DTSTART:${date(item.start)}`, ...(item.end ? [`DTEND:${date(item.end)}`] : []), `SUMMARY:${escape(recordText(item.visitType))}`, `LOCATION:${escape([item.clinic, item.room, item.scanner].filter(Boolean).map(value => recordText(value)).join(' · '))}`, 'END:VEVENT', 'END:VCALENDAR'];
  const url = URL.createObjectURL(new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'ehis-appointment.ics'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
root.addEventListener('click', event => {
  if (event.target.closest('[data-sync-cgm]')) return act('measurements/demo-cgm', {}, 'Demo sensor readings are up to date.');
  const target = event.target.closest('[data-portal-person],[data-language],[data-code],[data-signin-method],[data-phone-confirm],[data-signin-restart],[data-tab],[data-health],[data-measurement],[data-confirm],[data-calendar],[data-print],[data-skip],[data-action="sign-out"]');
  if (!target || acting) return;
  if (target.hasAttribute('data-skip')) { event.preventDefault(); root.querySelector('#portal-main').focus(); return; }
  if (target.dataset.language) {
    saveDrafts(); setLanguage(target.dataset.language); render();
    root.querySelector(state.view ? '.portal-user' : `[data-language="${getLanguage()}"]`)?.focus({ preventScroll: true });
    return;
  }
  if (target.dataset.signinMethod) { state.signIn.method = target.dataset.signinMethod; state.signIn.challenge = null; state.error = null; render(); root.querySelector('#portal-signin-fields input, #portal-signin-fields select')?.focus(); return; }
  if (target.hasAttribute('data-phone-confirm')) return submitSignIn(true);
  if (target.hasAttribute('data-signin-restart')) { clearSignInChallenge(); root.querySelector('#portal-signin-submit')?.focus(); return; }
  if (target.dataset.code) { state.signIn.personalCode = target.dataset.code; state.signIn.method ||= 'smart-id'; state.signIn.challenge = null; state.error = null; render(); root.querySelector('#portal-phone, #portal-signin-submit')?.focus(); return; }
  if (target.dataset.portalPerson !== undefined) { state.childId = target.dataset.portalPerson || null; return act(viewPath(), undefined, null); }
  if (target.dataset.tab) return navigate(target.dataset.tab, target.dataset.health).then(() => {
    const document = target.dataset.document && root.querySelector(`details[data-document="${CSS.escape(target.dataset.document)}"]`);
    if (document) { document.open = true; document.scrollIntoView({ block: 'start' }); document.querySelector('summary').focus({ preventScroll: true }); }
  });
  if (target.dataset.health) { saveDrafts(); state.health = target.dataset.health; render(); root.querySelector(`[data-health="${state.health}"][aria-pressed]`)?.focus(); return; }
  if (target.dataset.measurement) { saveDrafts(); state.measurement = target.dataset.measurement; render(); root.querySelector(`[data-measurement="${state.measurement}"]`)?.focus(); return; }
  if (target.dataset.confirm) return act(`appointments/${encodeURIComponent(target.dataset.confirm)}/confirm`, { expectedVersion: Number(target.dataset.version) }, 'Appointment confirmed.');
  if (target.dataset.calendar) return downloadCalendar(state.view.appointments.find(item => item.id === target.dataset.calendar));
  if (target.hasAttribute('data-print')) return window.print();
  return endSession(true);
});
root.addEventListener('input', event => {
  if (['portal-code', 'portal-phone'].includes(event.target.id)) { state.signIn[event.target.id === 'portal-code' ? 'personalCode' : 'phone'] = event.target.value; clearSignInChallenge(); state.error = null; root.querySelector('#portal-error').hidden = true; }
  if (event.target.id === 'portal-patient-search') filterSearch('portal-patient-search', '.portal-patient-results [data-searchable]', 'portal-patient-empty');
  if (event.target.id === 'portal-health-search') filterSearch('portal-health-search', '.portal-health-sections [data-searchable]', 'portal-health-empty');
});
root.addEventListener('change', event => {
  if (event.target.id === 'portal-certificate') { state.signIn.personalCode = event.target.value; clearSignInChallenge(); state.error = null; root.querySelector('#portal-error').hidden = true; }
});
root.addEventListener('submit', event => {
  event.preventDefault(); const form = event.target;
  if (form.dataset.reservationForm) return submitReservation(form);
  if (form.id === 'portal-sign-in') return submitSignIn();
  if (form.id === 'privacy-request') return act('privacy-requests', { kind: form.elements.kind.value, details: form.elements.details.value.trim() }, 'Request submitted for review.', form);
  if (form.id === 'portal-dialysis-dates') return act('me?dialysisFrom=' + encodeURIComponent(inputValue(form.querySelector('#portal-dialysis-from'))), undefined, null, form);
  if (form.id === 'portal-dialysis-booking') {
    const selected = form.querySelector('[name="slot"]:checked')?.value;
    const slot = state.view.dialysis.slots.find(item => JSON.stringify([item.templateId, item.start]) === selected);
    if (!slot) return reportError(new Error('Choose an available dialysis session.'));
    return act('dialysis-bookings', { templateId: slot.templateId, start: slot.start }, 'Dialysis session booked.', form);
  }
  // SIM13 5P9: the next message goes to the same person unless the patient changes it.
  if (form.dataset.messageForm !== undefined) state.messageTo = form.querySelector('#portal-message-to')?.value || '';
  if (form.dataset.messageForm !== undefined) return act(state.view.child ? viewPath(state.view.childId) + '/messages' : 'messages', { text: form.querySelector('#portal-message-text').value, ...(form.querySelector('#portal-message-to')?.value ? { toId: form.querySelector('#portal-message-to').value } : {}) }, 'Message sent to your care team.', form);
  if (form.id === 'portal-measurement') {
    const type = state.view.selfMeasurements.find(type => type.id === state.measurement) || state.view.selfMeasurements[0];
    const values = Object.fromEntries([...form.querySelectorAll('[data-value]')].map(input => [input.dataset.value, decimal(input.value)]));
    for (const [key, min, max] of type.fields) if (!Number.isFinite(values[key]) || values[key] < min || values[key] > max) return reportError(new Error(t('Enter a value from {min} to {max}.', { min, max })));
    if (type.id === 'bloodPressure' && values.systolic <= values.diastolic) return reportError(new Error('Systolic pressure must be higher than diastolic.'));
    const measured = parseDateTimeInput(form.querySelector('#portal-measured-at').value);
    if (!measured) return reportError(new Error('Enter when it was measured: within the last 30 days, not in the future.'));
    let at;
    try { at = tallinnTimeToISO(measured); }
    catch (error) { return reportError(error); }
    return act('measurements', { type: type.id, values, at }, 'Measurement saved.', form);
  }
  if (form.id === 'portal-consents') return act('consents', { consents: Object.fromEntries([...form.querySelectorAll('input[type="checkbox"]')].map(input => [input.name, input.checked])) }, 'Consents saved.', form);
  if (form.dataset.cancel) return act(`appointments/${encodeURIComponent(form.dataset.cancel)}/cancel`, { expectedVersion: Number(form.dataset.version), reason: form.querySelector('[name="reason"]').value }, 'Appointment cancelled.', form);
  if (form.dataset.questionnaire) return act(`questionnaires/${encodeURIComponent(form.dataset.questionnaire)}`, { answers: [...form.querySelectorAll('fieldset')].map((set, index) => Number(set.querySelector(`input[name="q${index}"]:checked`)?.value ?? -1)) }, 'Thank you. Your answers were sent to your care team.', form);
});
// The portal and staff workspace have separate identities. Only the public session
// marker crosses portal tabs. Clinical data and drafts stay in this document.
const eventKey = 'ehis.portal.session-event';
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(eventKey) : null;
let lockTimer, statusTimer, statusRequest, deadline = 0, lastActivity = 0, lastCheck = 0;
let pendingLogout = history.state?.portalLogout || null, signingOut = false;
function signal(type, id) {
  const message = { type, id };
  try { localStorage.setItem(eventKey, JSON.stringify(message)); } catch {}
  channel?.postMessage(message);
}
function wasClosed(id) {
  try {
    const message = JSON.parse(localStorage.getItem(eventKey));
    return message?.type === 'logout' && message.id === id;
  } catch { return false; }
}
function boundary(message) {
  if (!message?.id) return;
  if (message.type === 'logout' && message.id === sessionId) lockForLogout(message.id);
  if (message.type === 'closed' && (message.id === pendingLogout || message.id === sessionId)) endSession();
  if (message.type === 'login' && (pendingLogout || sessionId) && message.id !== (pendingLogout || sessionId)) endSession();
}
channel?.addEventListener('message', event => boundary(event.data));
window.addEventListener('storage', event => {
  if (event.key !== eventKey || !event.newValue) return;
  try { boundary(JSON.parse(event.newValue)); } catch {}
});
function resetPatient() {
  state.view = state.childId = null; state.drafts = {}; editedForms.clear();
  state.signIn = { method: null, personalCode: '', phone: '', challenge: null };
  state.notice = state.error = null;
  state.tab = 'overview'; state.health = 'all'; state.measurement = 'weight';
  deadline = lastActivity = 0;
}
function cancelStatusCheck() {
  clearTimeout(statusTimer);
  statusRequest?.abort();
  statusRequest = null;
}
function cover() {
  root.hidden = true;
  root.inert = true;
  privacy.replaceChildren();
  privacy.hidden = false;
  clearTimeout(lockTimer); cancelStatusCheck();
  lastCheck = 0;
  if (state.view) saveDrafts();
  state.view = null;
  root.replaceChildren();
  root.removeAttribute('aria-busy');
  acting = false;
  return ++sessionGeneration;
}
function reveal() {
  if (document.hidden) return;
  root.hidden = false;
  root.inert = false;
  render();
  privacy.hidden = true;
}
function showLogoutLock() {
  privacy.innerHTML = signingOut ? `<p>${h(t('Signing out…'))}</p>`
    : `<p>${h(t('This portal is locked. Server sign-out could not be confirmed.'))}</p><button class="primary-button" type="button" data-retry-logout>${h(t('Retry sign-out'))}</button>`;
}
function lockForLogout(id) {
  cover();
  sessionId = null;
  pendingLogout = id;
  resetPatient();
  history.replaceState({ portalLogout: id }, '', location.pathname + location.search);
  showLogoutLock();
}
async function confirmLogout() {
  if (!pendingLogout || signingOut) return;
  const id = pendingLogout;
  signingOut = true;
  showLogoutLock();
  let confirmed;
  try { confirmed = (await call('logout', {}, id)).signedOut === true; }
  catch (error) {
    // The old session has expired or been replaced. Never retry under a newer account.
    confirmed = error.status === 401 || error.code === 'session_changed';
  }
  if (pendingLogout !== id) return;
  signingOut = false;
  if (!confirmed) return showLogoutLock();
  if (wasClosed(id)) signal('closed', id);
  else channel?.postMessage({ type: 'closed', id });
  endSession();
}
function endSession(logout = false) {
  if (logout && sessionId) {
    lockForLogout(sessionId);
    signal('logout', pendingLogout);
    return confirmLogout();
  }
  cover();
  pendingLogout = sessionId = null;
  signingOut = false;
  resetPatient();
  history.replaceState({ portalSignedOut: true }, '', location.pathname + location.search);
  reveal();
}
function accept(status) {
  if (!sessionId || status.sessionId !== sessionId || wasClosed(sessionId)) return false;
  const remaining = Math.min(status.idleExpiresAt, status.expiresAt) - status.serverNow;
  if (!Number.isFinite(remaining) || remaining <= 0) return false;
  // A slow status response can arrive after a newer activity or save response.
  if (status.serverNow < lastCheck) return true;
  lastCheck = status.serverNow;
  deadline = Date.now() + remaining;
  clearTimeout(lockTimer); clearTimeout(statusTimer);
  lockTimer = setTimeout(() => document.hidden ? cover() : endSession(true), remaining);
  statusTimer = setTimeout(() => checkSession(), 15000);
  return true;
}
async function checkSession({ activity = false, returning = false } = {}) {
  if (!sessionId || root.hidden || document.hidden) return;
  if (Date.now() >= deadline) return endSession(true);
  if (!activity && statusRequest) return;
  const generation = sessionGeneration;
  const request = activity ? null : new AbortController();
  if (request) statusRequest = request;
  try {
    // Only the child endpoint also verifies the parent's current right to see this child.
    const path = returning && state.view?.child ? viewPath(state.view.childId) : 'session/status';
    const status = activity ? await call('session/activity', {}) : await call(path, undefined, sessionId, request.signal);
    if (generation !== sessionGeneration || request?.signal.aborted) return;
    if (status.authenticated === false || !accept(status)) endSession();
  } catch (error) {
    if (generation !== sessionGeneration || request?.signal.aborted) return;
    if (error.status === 401 || error.status === 403 || error.code === 'session_changed') endSession();
    else restore();
  } finally {
    if (statusRequest === request) statusRequest = null;
  }
}
async function restore() {
  const generation = cover();
  if (document.hidden) return;
  if (pendingLogout) return showLogoutLock();
  const entry = history.state;
  if (entry?.portalSignedOut || entry?.portalSession && sessionId && entry.portalSession !== sessionId) return endSession();
  const showStatus = setTimeout(() => {
    if (generation === sessionGeneration && !document.hidden) privacy.textContent = t('Checking portal access…');
  }, 250);
  try {
    // Neither this check nor reading a released view extends the idle deadline.
    const status = await call('session/status', undefined, null);
    if (generation !== sessionGeneration) return;
    // The organisation's default language (Estonian on the shared demo) applies until the patient chooses one.
    applyDefaultLanguage(status.defaultLanguage);
    if (status.authenticated === false && !sessionId && !entry?.portalSession) { reveal(); return; }
    const expected = sessionId || entry?.portalSession;
    if (!status.authenticated || !status.sessionId || (expected && status.sessionId !== expected)) return endSession();
    if (wasClosed(status.sessionId)) return lockForLogout(status.sessionId);
    sessionId = status.sessionId;
    const view = await call(viewPath());
    if (generation !== sessionGeneration) return;
    if (!view.patient || !accept(view)) return endSession();
    setDemoClock({ mode: view.clockMode, now: view.now });
    state.view = view; state.tab = readTab(); state.notice = state.error = null;
    history.replaceState({ portalSession: sessionId }, '');
    reveal();
  } catch (error) {
    if (generation !== sessionGeneration) return;
    if (error.status === 401 || error.status === 403 || error.code === 'session_changed') return endSession();
    privacy.innerHTML = `<p>${h(t('Portal access could not be confirmed.'))}</p><button class="primary-button" type="button" data-retry>${h(t('Try again'))}</button><button class="text-button" type="button">${h(t('Sign out'))}</button>`;
  } finally {
    clearTimeout(showStatus);
  }
}
privacy.addEventListener('click', event => {
  if (event.target.matches('[data-retry-logout]')) confirmLogout();
  else if (event.target.matches('[data-retry]')) restore();
  else if (event.target.matches('button')) endSession(true);
});
root.addEventListener('input', event => {
  const form = event.target.closest('form');
  if (event.isTrusted && state.view && form && form.id !== 'portal-dialysis-dates' && !event.target.closest('.hd-filters')) editedForms.add(formKey(form));
});
window.addEventListener('beforeunload', event => {
  if (editedForms.size) { event.preventDefault(); event.returnValue = true; }
});
function noteActivity(event) {
  if (!state.view || root.hidden) return;
  if (Date.now() >= deadline) {
    event.stopImmediatePropagation();
    return endSession(true);
  }
  if (event.isTrusted && Date.now() - lastActivity >= 60000) {
    lastActivity = Date.now();
    checkSession({ activity: true });
  }
}
for (const name of ['pointerdown', 'keydown', 'input']) document.addEventListener(name, noteActivity, true);
window.addEventListener('pagehide', cover, true);
window.addEventListener('pageshow', event => { if (event.persisted) restore(); }, true);
window.addEventListener('popstate', restore, true);
window.addEventListener('focus', () => checkSession({ returning: true }));
// Ordinary tab switches keep the live view. A covered page still needs a full restore.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) cancelStatusCheck();
  else if (root.hidden) restore();
  else checkSession({ returning: true });
}, true);
root.addEventListener('click', event => {
  if (!state.view || !event.target.closest('[data-download-copy]')) return;
  const link = document.createElement('a');
  const { sessionId: marker, expiresAt, idleExpiresAt, serverNow, ...released } = state.view;
  link.href = URL.createObjectURL(new Blob([JSON.stringify(released, null, 2)], { type: 'application/json' }));
  link.download = 'portal.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
restore();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => null);
