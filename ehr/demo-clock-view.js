import { getDemoNow, setDemoClock, tallinnDate, tallinnTimeToISO } from './model.js';
import { t, localeTag } from './i18n.js';
import { h, errorBox } from './views.js';
import { parseDateTimeInput, formatDateTimeInput } from './date-input.js';

let app, syncing = false, generation = 0;
const modeLabel = mode => t(mode === 'live' ? 'Live time' : 'Fixed demo time');
const displayTime = now => new Intl.DateTimeFormat(localeTag(), { timeZone: 'Europe/Tallinn', dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' }).format(new Date(now));
const fieldTime = now => formatDateTimeInput(`${tallinnDate(now)}T${new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(now))}`);

export function demoClockHeader(clock, now = getDemoNow()) {
  const mode = clock?.mode || 'fixed';
  return `<span class="clock" data-now="${h(now)}" data-mode="${mode}" title="${h(t('Demo clock'))}"><span data-demo-clock-display>${h(displayTime(now))}</span> <span class="demo-clock-mode">${h(modeLabel(mode))}</span></span>`;
}

export function applyDemoClock(clock) {
  if (!clock || (app.state.clock && clock.version < app.state.clock.version)) return;
  generation++;
  app.state.clock = clock;
  setDemoClock(clock);
  updateClockDisplay();
}

function updateClockDisplay() {
  if (!app.state.currentUser) return;
  const now = getDemoNow(), clock = app.state.clock;
  const header = app.root.querySelector('.clock');
  if (header) {
    header.dataset.now = now;
    header.dataset.mode = clock?.mode || 'fixed';
    header.querySelector('[data-demo-clock-display]').textContent = displayTime(now);
    header.querySelector('.demo-clock-mode').textContent = modeLabel(clock?.mode);
  }
  app.root.querySelectorAll('[data-demo-clock-current]').forEach(element => { element.textContent = displayTime(now); });
  const form = app.root.querySelector('#demo-clock-form');
  if (form && clock && Number(form.dataset.version) !== clock.version) form.querySelector('[data-demo-clock-reload]').hidden = false;
}

export function renderDemoClockSettings() {
  const clock = app.state.clock || { mode: 'fixed', version: 0 }, live = clock.mode === 'live';
  const timeField = app.timeField('demo-clock-time', 'Fixed date and time', getDemoNow()).replace('<input ', `<input ${live ? 'disabled' : 'required'} `);
  return `<section class="panel" data-demo-clock-card><div class="panel-header"><div><h2>${h(t('Demo clock'))}</h2><p>${h(t('All demo dates and times use Europe/Tallinn.'))}</p></div></div><div class="panel-body stack"><p>${h(t('Current demo time'))}: <strong data-demo-clock-current>${h(displayTime(getDemoNow()))}</strong></p><form id="demo-clock-form" class="stack" data-version="${clock.version}"><div class="field-grid"><label class="field">${h(t('Clock mode'))}<span class="select-wrap"><select id="demo-clock-mode" aria-label="${h(t('Clock mode'))}"><option value="live" ${live ? 'selected' : ''}>${h(modeLabel('live'))}</option><option value="fixed" ${live ? '' : 'selected'}>${h(modeLabel('fixed'))}</option></select></span></label><div id="demo-clock-fixed" ${live ? 'hidden' : ''}>${timeField}</div></div><p class="small muted">${h(t('Live time follows the real clock. Fixed time stays at the selected date and time. Existing records keep their saved timestamps.'))}</p>${errorBox('demo-clock-error')}<p data-demo-clock-saved class="small" role="status" hidden>${h(t('Demo clock saved.'))}</p><div class="row wrap"><button type="submit" class="primary-button">${h(t('Save demo clock'))}</button><button type="button" class="secondary-button" data-demo-clock-reload hidden>${h(t('Reload clock settings'))}</button></div></form></div></section>`;
}

function replaceClockCard() {
  app.root.querySelector('[data-demo-clock-card]').outerHTML = renderDemoClockSettings();
  updateClockDisplay();
}

async function refreshClock() {
  if (!app.state.currentUser || document.hidden || syncing) return;
  syncing = true;
  const started = generation, userId = app.state.currentUser.id;
  try {
    const clock = await app.api('clock');
    if (started === generation && userId === app.state.currentUser?.id) applyDemoClock(clock);
  } catch { /* The API handles expired sessions; a clock poll leaves all drafts intact. */ }
  finally { syncing = false; }
}

export function installDemoClock(context) {
  app = context;
  app.root.addEventListener('change', event => {
    if (event.target.id !== 'demo-clock-mode') return;
    const input = app.root.querySelector('#demo-clock-time'), fixed = event.target.value === 'fixed';
    if (fixed && !input.dataset.edited && app.state.clock?.mode === 'live') input.value = fieldTime(getDemoNow());
    input.disabled = !fixed;
    input.required = fixed;
    app.root.querySelector('#demo-clock-fixed').hidden = !fixed;
  });
  app.root.addEventListener('input', event => {
    if (event.target.id === 'demo-clock-time') event.target.dataset.edited = 'true';
    if (event.target.closest('#demo-clock-form')) {
      app.root.querySelector('#demo-clock-error').hidden = true;
      app.root.querySelector('[data-demo-clock-saved]').hidden = true;
    }
  });
  app.root.addEventListener('click', event => { if (event.target.closest('[data-demo-clock-reload]')) replaceClockCard(); });
  app.root.addEventListener('submit', async event => {
    const form = event.target;
    if (form.id !== 'demo-clock-form') return;
    event.preventDefault();
    if (!app.state.currentUser?.admin || form.dataset.saving) return;
    const errorBox = form.querySelector('#demo-clock-error');
    try {
      const body = { mode: form.querySelector('#demo-clock-mode').value, expectedVersion: Number(form.dataset.version) };
      if (body.mode === 'fixed') {
        const now = parseDateTimeInput(form.querySelector('#demo-clock-time').value);
        if (!now) throw new Error('Choose a valid local date and time.');
        tallinnTimeToISO(now);
        body.now = now;
      }
      form.dataset.saving = 'true';
      form.inert = true;
      form.setAttribute('aria-busy', 'true');
      app.applyWorkspace(await app.api('admin/clock', body, 'PUT'));
      replaceClockCard();
      app.root.querySelector('[data-demo-clock-saved]').hidden = false;
    } catch (error) {
      if (!form.isConnected) return;
      if (error.status === 409) {
        const current = error.data?.clock;
        if (current?.mode && current.now) applyDemoClock(current);
        form.querySelector('[data-demo-clock-reload]').hidden = false;
      }
      errorBox.textContent = t(error.message);
      errorBox.hidden = false;
    } finally {
      delete form.dataset.saving;
      form.inert = false;
      form.removeAttribute('aria-busy');
    }
  });
  setInterval(updateClockDisplay, 1000);
  setInterval(refreshClock, 30000);
  window.addEventListener('focus', refreshClock);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { updateClockDisplay(); refreshClock(); } });
}
