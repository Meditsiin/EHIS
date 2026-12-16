import { t, getLanguage, setLanguage } from './i18n.js';
import { allows, roleLabels, fieldAccessLevel } from './permissions.js';
import { h, r, icon, field, footer, errorBox, addButton, select } from './views.js';
import { patientSearchField, patientLabel } from './patient-search.js';
import { addressInput } from './address-search.js';
import { billingBlock, money } from './billing-view.js';
import { canCheckDebt, canInitiateInvoice } from './billing.js';
import { showRegister } from './adt.js';
import { showBook } from './outpatient.js';
import { transportActions } from './discharge.js';

const contactFields = { phone: 'Phone', email: 'Email', address: 'Address' };
const button = (label, action, glyph = '') => `<button class="secondary-button" ${action}>${glyph ? icon(glyph) : ''}${h(t(label))}</button>`;
const panel = (label, actions, content) => `<section class="panel"><div class="panel-header spread"><h2>${h(t(label))}</h2><div class="row wrap">${actions}</div></div>${content}</section>`;

function patientWork({ state, stamp, record }) {
  const item = record();
  if (!item) return '';
  const patient = item.patient, user = state.currentUser;
  const content = [`<div class="spread"><h2>${h(patient.name)}</h2><span>${h([patient.dob, patient.personalCode, patient.id].filter(Boolean).join(' · '))}</span></div>`];
  if (patient.contact) {
    const edit = allows(user, 'editPatient') && Object.keys(patient.contact).some(key => fieldAccessLevel(user, 'contact.' + key) === 'write');
    const contacts = Object.entries(patient.contact).map(([key, value]) => `<div><small>${h(t(contactFields[key]))}</small><div>${h(value || '–')}</div></div>`).join('');
    content.push(panel('Contact details', edit ? button('Edit', 'data-support-contact', 'edit') : '',
      `<div class="support-info">${contacts}<div><small>${h(t('EHIF insurance (demo)'))}</small><div>${h(t(patient.insurance?.status || 'Insurance unknown'))}</div></div></div>`));
  }
  if (item.events) {
    const studies = item.events.map(event => `<div class="spread"><strong>${r(event.label)}</strong><span>${event.plannedAt ? stamp(event.plannedAt) + ' · ' : ''}${r(event.status)}</span></div>`).join('');
    const trips = item.transports.map(trip => `<article class="work-task"><div><strong>${stamp(trip.time)} · ${r(trip.mode)}</strong><p>${h(trip.from)} → ${h(trip.to)}</p><p>${[trip.oxygen ? t('Oxygen required') : t('No oxygen required'), trip.isolation && t('Isolation required'), trip.attendant && t('Attendant required')].filter(Boolean).map(h).join(' · ')}</p></div><div class="row wrap">${r(trip.status)}${transportActions(trip)}</div></article>`).join('');
    content.push(panel('Patient transport', button('Book transport', 'data-transport-calendar', 'calendar'), `<div class="stack support-inset">${studies}${trips}</div>`));
  }
  if (allows(user, 'book') && state.support.booking) {
    const visits = state.outpatient.appointments.filter(entry => entry.patientId === patient.id && entry.status !== 'Cancelled')
      .toSorted((a, b) => a.start.localeCompare(b.start)).map(entry => `<article class="work-task"><div><strong>${stamp(entry.start)} · ${r(entry.clinic)}</strong><p>${r(entry.visitType)} · ${r(entry.room)} · ${r(entry.status)}</p></div>
        ${entry.status === 'Booked' ? `<div class="row wrap">${button('Move appointment', `data-op-move="${h(entry.id)}"`, 'edit')}${button('Cancel appointment', `data-op-cancel="${h(entry.id)}"`)}</div>` : ''}</article>`).join('');
    content.push(panel('Appointments', addButton('Book appointment', 'data-support-book'), visits));
  }
  if (item.chargeRows) {
    const choices = item.encounters.map(visit => [visit.id, `${r(visit.type)} · ${stamp(visit.start)} · ${r(visit.status)}`]);
    const actions = (canInitiateInvoice(user) ? button('Start invoice', 'data-bil-invoice') : '') +
      (canCheckDebt(user) ? button('Check debt', 'data-bil-debt') : '');
    const invoices = state.billing.invoices.filter(invoice => invoice.encounterId === state.encounterId).map(invoice =>
      `<button class="encounter-item" data-bil-show="${h(invoice.id)}"><strong>${h(invoice.number)} · ${h(invoice.id)}</strong><span>${r(invoice.payer.label)} · ${h(money(invoice.total))} · ${r(invoice.status)}</span>${invoice.rejectionReason ? `<span class="badge red">${r(invoice.rejectionReason)}</span>` : ''}</button>`).join('');
    content.push(panel('Services and billing', choices.length ? actions : '', choices.length ? `<div class="support-inset stack">${field('Encounter', select('support-visit', 'Encounter', choices, state.encounterId))}${invoices}${billingBlock()}</div>` : ''));
  }
  return content.join('');
}

export function installSupport(app) {
  const { root, state, dialog, api, render, applyWorkspace, record, feedback, openDialog, saveChange } = app;
  let sequence = 0, search = '', results = [], next = null, account;
  const options = () => {
    const rows = state.currentUser.supportRole === 'registrar' ? results :
      state.support.directory.filter(row => patientLabel(row).toLowerCase().includes(search.toLowerCase()));
    return rows.map(row => `<button class="encounter-item" data-support-id="${h(row.id)}" aria-pressed="${row.id === state.patientId}"><strong>${h(row.name)}${row.bed ? ' · ' + h(t('Bed')) + ' ' + h(row.bed) : ''}</strong><span>${h([row.dob, row.id].filter(Boolean).join(' · '))}</span>${row.rejected ? `<span class="badge red">${h(t('Rejected'))}</span>` : ''}</button>`).join('') +
      (next !== null ? button('Load more', 'data-support-more') : !rows.length && search ? `<p class="empty">${h(t('No patients match these filters.'))}</p>` : '');
  };
  async function find(offset = 0) {
    const token = ++sequence, list = root.querySelector('#support-results');
    if (!offset) { results = []; next = null; }
    if (state.currentUser.supportRole === 'registrar' && search.trim()) {
      if (!offset) list.replaceChildren();
      try {
        const data = await api('patients?' + new URLSearchParams({ q: search.trim(), offset }));
        if (sequence !== token || !list.isConnected) return;
        results.push(...data.patients);
        next = data.nextOffset;
      } catch (error) { if (sequence === token) list.textContent = t(error.message); return; }
    }
    list.innerHTML = options();
  }
  async function choose(id) {
    const token = ++sequence;
    try {
      const data = await api('workspace?patient=' + encodeURIComponent(id));
      if (token !== sequence || account !== data.session.sessionId || !state.support) return;
      applyWorkspace(data);
      if (!record()) feedback('Your staff role cannot use this workspace.', true);
      render();
    } catch (error) { feedback(error.message, true); render(); }
  }
  root.addEventListener('input', event => {
    if (event.target.id !== 'support-query') return;
    search = event.target.value;
    find();
  });
  root.addEventListener('keydown', event => {
    if (event.target.id !== 'support-query' || !['Enter','Tab'].includes(event.key) || event.shiftKey) return;
    const first = root.querySelector('[data-support-id]');
    if (first && search.trim()) { event.preventDefault(); choose(first.dataset.supportId); }
  });
  root.addEventListener('change', event => {
    if (event.target.id === 'support-visit') { state.encounterId = event.target.value; render(); }
  });
  root.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!state.support || !target) return;
    const data = target.dataset;
    if (data.supportId) choose(data.supportId);
    if ('supportMore' in data) find(next);
    if ('supportLanguage' in data) { setLanguage(getLanguage() === 'et' ? 'en' : 'et'); render(); }
    if ('supportRegister' in data) showRegister({ afterSave: id => { search = ''; results = []; next = null; if (state.patientId !== id) choose(id); } });
    if ('supportBook' in data) showBook({ patientId: state.patientId });
    if ('supportContact' in data) {
      const patient = record().patient;
      const fields = Object.entries(patient.contact).filter(([key]) => fieldAccessLevel(state.currentUser, 'contact.' + key) === 'write')
        .map(([key, value]) => field(contactFields[key], key === 'address' ? addressInput('support-address', 'Address', value)
          : `<input name="${key}" value="${h(value || '')}" maxlength="${key === 'phone' ? 24 : 120}"/>`)).join('');
      openDialog('Contact details', `<form class="stack" id="support-contact"><strong>${h(patientLabel(patient))}</strong>${fields}${errorBox()}</form>`, footer('support-contact', 'Save'));
    }
  });
  dialog.addEventListener('submit', event => {
    if (event.target.id !== 'support-contact') return;
    event.preventDefault();
    const changed = [...event.target.querySelectorAll('input[name]')].filter(input => input.value !== input.defaultValue);
    const value = Object.fromEntries(changed.map(input => [input.name, input.value || null]));
    saveChange('patients/' + encodeURIComponent(state.patientId) + '/details/contact', { value }, 'Contact details saved.', { method: 'PUT', errorId: 'dialog-error' });
  });
  return () => {
    const user = state.currentUser;
    if (account !== state.session.sessionId) { sequence++; search = ''; results = []; next = null; account = state.session.sessionId; }
    const registration = user.supportRole === 'registrar' && allows(user, 'register');
    const label = roleLabels[user.supportRole] || 'No clinical work area';
    const scroll = root.querySelector('#support-results')?.scrollTop || 0;
    root.innerHTML = `<main class="support-work"><header class="spread"><div class="row wrap"><strong>EHIS</strong><h1>${h(t(label))}</h1></div>
      <div class="row wrap"><span>${h(user.name)}</span><button class="text-button" data-support-language>${getLanguage() === 'et' ? 'EN' : 'ET'}</button>${button('Sign out', 'data-action="sign-out"')}</div></header>
      ${app.feedbackHtml()}<div id="workspace" class="support-grid">${user.supportRole ? `<section class="panel stack support-lookup">${patientSearchField('support-query', search)}${registration ? addButton('Register patient', 'data-support-register') : ''}<div id="support-results">${options()}</div></section><section class="stack support-work-items">${patientWork(app)}</section>` : ''}</div></main>`;
    const list = root.querySelector('#support-results');
    if (list) list.scrollTop = scroll;
  };
}
