import { t } from './i18n.js';
import { visitTypes } from './outpatient.js';
import { studiesOf } from './orders.js';
import { getDemoNow } from './model.js';
import { cutoff, policyFor } from './reservations.js';
import { h, r, icon, field, select, searchableSelect, footer, errorBox } from './views.js';

export function policyPanel(policies) {
  if (!policies) return '';
  return `<section class="panel"><div class="panel-header wrap"><div><h2>${h(t('Reservation policies'))}</h2>
    <p>${h(t(policies.working ? 'Clinic minimum in working hours · direct {move}, automatic {auto}' : 'Clinic minimum in hours · direct {move}, automatic {auto}', policies.defaults))}</p></div>
    <button class="secondary-button" data-reservation-policies>${icon('edit')}${h(t('Edit policies'))}</button></div></section>`;
}

export function installReservationAdmin({ root, dialog, state, timeField, readInputTime, stamp, openDialog, saveChange }) {
  root.addEventListener('click', event => {
    if (!event.target.closest('[data-reservation-policies]')) return;
    const policies = structuredClone(state.interop.reservationPolicies);
    const studies = studiesOf(state.orderConfig);
    const modalities = [...new Set(studies.map(item => item.modality).filter(Boolean))];
    const options = [['', h(t('Hospital defaults'))], ...[...visitTypes, 'Dialysis', ...modalities].map(key => [key, r(key)]),
      ...studies.map(item => [item.id, r(item.label)])];
    const number = (name, label, value, min = 0, max = 720) => field(label, `<input type="number" name="${name}" min="${min}" max="${max}" value="${value}" required/>`);
    const check = (name, label, value) => `<label class="check-row"><input type="checkbox" name="${name}" ${value ? 'checked' : ''}/>${h(t(label))}</label>`;
    openDialog('Reservation policies', `<form id="reservation-policies" class="stack">
      ${field('Service', searchableSelect('reservation-service', 'Service', options, ''))}
      <div class="stack" data-rule></div>
      <strong>${h(t('All services'))}</strong>
      <div class="field-grid">${number('maxCycle', 'Maximum patients per exchange', policies.maxCycle, 2, 3)}${number('offerHours', 'Offer lifetime (hours)', policies.offerHours, 1, 48)}</div>
      ${check('working', 'Count clinic hours only (Mon–Fri 08:00–17:00, excluding holidays)', policies.working)}
      ${timeField('reservation-preview', 'Example appointment', Date.parse(getDemoNow()) + 14 * 86400000)}
      <p data-preview aria-live="polite"></p>${errorBox()}</form>`, footer('reservation-policies', 'Save'), 'Settings');
    const form = dialog.querySelector('#reservation-policies'), controls = form.elements;
    const picker = form.querySelector('#reservation-service');
    let key = '';
    function render() {
      const rule = policyFor(policies, key, studies.find(item => item.id === key)?.modality);
      form.querySelector('[data-rule]').innerHTML = `
        ${key ? check('inherit', 'Use inherited policy', !policies.overrides[key]) : ''}
        <fieldset class="stack" ${key && !policies.overrides[key] ? 'disabled' : ''}>
        ${field('Patient access', select('reservation-mode', 'Patient access', [['automatic', h(t('Direct changes and requests'))], ['direct', h(t('Direct changes and offers only'))], ['staff', h(t('Staff only'))]], rule.mode, 'name="mode"'))}
        <div class="field-grid">${number('cancel', 'Cancellation notice (hours)', rule.cancel)}${number('move', 'Change notice (hours)', rule.move)}${number('automatic', 'Automatic move notice (hours)', rule.automatic)}</div>
        ${check('exchange', 'Allow exchanges', rule.exchange)}</fieldset>`;
      preview();
    }
    function collect() {
      if (controls.inherit?.checked) delete policies.overrides[key];
      else {
        const rule = { mode: controls.mode.value, cancel: +controls.cancel.value, move: +controls.move.value,
          automatic: +controls.automatic.value, exchange: controls.exchange.checked };
        if (key) policies.overrides[key] = rule;
        else policies.defaults = rule;
      }
    }
    function preview() {
      const result = form.querySelector('[data-preview]');
      try {
        const at = readInputTime('#reservation-preview');
        const by = control => stamp(cutoff(at, Math.max(0, Math.min(720, Math.trunc(+control.value))), controls.working.checked));
        result.textContent = !at ? '' : controls.mode.value === 'staff' ? t('Staff only') :
          [t('Cancel by {time}', { time: by(controls.cancel) }), t('Change by {time}', { time: by(controls.move) }),
            ...(controls.mode.value === 'automatic' ? [t('Automatic moves until {time}', { time: by(controls.automatic) })] : [])].join(' · ');
      } catch { result.textContent = ''; }
    }
    form.addEventListener('change', event => {
      if (event.target === picker) { collect(); key = picker.value; render(); }
      if (event.target === controls.inherit) { collect(); render(); }
      preview();
    });
    form.addEventListener('input', preview);
    form.addEventListener('submit', event => {
      event.preventDefault();
      collect();
      Object.assign(policies, { maxCycle: +controls.maxCycle.value, offerHours: +controls.offerHours.value, working: controls.working.checked });
      saveChange('admin/reservations', policies, 'Reservation policies saved.', { errorId: 'dialog-error' });
    });
    render();
  });
}
