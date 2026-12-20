import { h, r, icon, field, inputValue, footer, errorBox, addButton, searchableSelect } from './views.js';
import { t, recordText } from './i18n.js';
import { canManageBeds } from './care-teams.js';
import { refreshSearchSelect, upgradeSearchSelects } from './search-select.js';
import { wardById, locatedIn } from './wards.js';
import { today } from './model.js';
import { effectiveRows, hostDepartment, treatingId, planned, used, usedKey } from './bed-capacity.js';

let app;
const census = () => app.state.capacity;
const unit = id => census()?.services.find(item => item.id === id)?.label || id;
const wardData = id => census()?.wards.find(item => item.wardId === id);
const codes = { medicine: 'IM', rheumatology: 'RHE', nephrology: 'NEP' };
const code = id => Object.hasOwn(codes, id) ? t(codes[id]) : recordText(unit(id)).slice(0, 3).toLocaleUpperCase();
const options = () => census().services.map(item => [item.id, r(item.label)]);
const wardOf = label => hostDepartment(label)?.wards.find(item => item.label === label);
export function serviceDescription(record) {
  if (!record || record.patient.location?.setting !== 'Inpatient' || !app || !census()) return '';
  const departmentId = treatingId(record);
  return departmentId ? recordText(unit(departmentId)) : '';
}

// SIM17 owner decision: a step-down from intensive care follows the receiving ward's department; other transfers keep theirs.
// shortcut: the seeded ICU and NICU ward ids only; mark wards as intensive in the organisation structure if admins add more.
const intensiveWard = label => ['icu', 'nicu'].some(id => hostDepartment(label)?.wards.some(ward => ward.id === id && locatedIn(label, ward)));
export const stepDownDepartment = (from, to) => intensiveWard(from) && !intensiveWard(to) ? hostDepartment(to)?.id || null : null;
// A doctor moving the patient to a ward of another department defaults to that department (editable). Nurses keep the step-down rule.
export const receivingDepartment = (from, to) => stepDownDepartment(from, to) || (hostDepartment(from)?.id !== hostDepartment(to)?.id ? hostDepartment(to)?.id || null : null);
// Transfers keep the current service unless they step down (the default stays editable). New admissions follow the ward
// until the clinician selects a department.
export function serviceField(ward, current = null, editable = true, reservedDepartment = null) {
  if (!app || !census()) return '';
  const previous = current ? treatingId(current) : '', id = reservedDepartment || previous || hostDepartment(ward)?.id;
  const control = editable ? searchableSelect('treating-unit', 'Treating department', options(), id, 'required') :
    `<strong>${r(unit(id))}</strong><input type="hidden" id="treating-unit" value="${h(id)}"/>`;
  queueMicrotask(placementNote);
  return `<div class="bed-service" data-previous-unit="${h(previous)}">${field('Treating department', control)}<div class="small" data-placement-note role="status"></div></div>`;
}
function placementNote() {
  const form = app.dialog.querySelector('.bed-service')?.closest('form');
  if (!form) return;
  const departmentId = form.querySelector('#treating-unit').value;
  const ward = wardOf(form.dataset.ward || form.querySelector('#adt-ward,#ed-ward')?.value);
  const number = form.dataset.bed || form.querySelector('#adt-bed,#ed-bed')?.value;
  const target = wardData(ward?.id), note = form.querySelector('[data-placement-note]');
  note.textContent = '';
  if (!target || !departmentId) return;
  const date = inputValue(form.querySelector('#bed-from')) || today();
  const rows = effectiveRows(target.plan, date);
  const allocation = rows.find(row => row.departmentId === departmentId);
  const current = target.rows.find(row => row.departmentId === departmentId);
  const protectedBy = rows.find(row => row.protectedBeds.includes(number));
  const kind = target.kinds[number], messages = [];
  if (!allocation) messages.push(t('Outside allocation · {department}', { department: recordText(unit(departmentId)) }));
  if (protectedBy && protectedBy.departmentId !== departmentId) messages.push(t('Protected for {department}', { department: recordText(unit(protectedBy.departmentId)) }));
  if (kind && !form.dataset.ward) {
    const record = form.id === 'adt-transfer-form' && app.record();
    const same = record && treatingId(record) === departmentId && record.patient.location.ward === ward.label && target.kinds[record.patient.location.bed] === kind;
    const count = (current?.[usedKey(kind)] || 0) + (same ? 0 : 1), limit = allocation?.[kind] || 0;
    if (count > limit) messages.push(t('After placement · {type} {used}/{plan} (+{extra})', { type: t(kind === 'intensive' ? 'Intensive care' : 'General beds'), used: count, plan: limit, extra: count - limit }));
  }
  note.textContent = messages.join(' · ');
}
const ratio = (value, limit) => `<span class="capacity-count">${value} / ${limit}${value > limit ? ` <span class="badge amber">+${value - limit}</span>` : ''}</span>`;
function usageTable(rows, filter = false) {
  const heading = ['Treating department', 'Intensive care', 'General beds', 'Total', ...(filter ? [] : ['Over plan by ward', 'Outside allocation']), 'Awaiting bed allocation'];
  const cell = (value, index) => `<td data-label="${h(t(heading[index]))}">${value}</td>`;
  return `<div class="table-scroll capacity-scroll"><table class="capacity-table"><thead><tr>${heading.map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${rows.map(row => {
    const label = r(row.label || unit(row.departmentId));
    const button = `<button class="text-button" data-ward-service="${h(row.departmentId)}" aria-pressed="${app.state.bedService === row.departmentId}">${label}</button>`;
    return `<tr><th>${filter ? button : label}${filter && row.outside ? ` <span class="badge amber">${h(t('Outside allocation'))}</span>` : ''}</th>
      ${cell(ratio(row.usedIntensive, row.intensive), 1)}${cell(ratio(row.usedGeneral, row.general), 2)}${cell(ratio(used(row), planned(row)), 3)}
      ${filter ? '' : cell(row.overflow ? `<span class="badge amber">+${row.overflow}</span>` : '0', 4) + cell(row.outside, 5)}${cell(row.waiting, heading.length - 1)}</tr>`;
  }).join('')}</tbody></table></div>`;
}
export const allocationButton = id => `<button class="secondary-button" data-allocation="${h(id)}">${icon('edit')}${h(t('Bed allocation'))}</button>`;
function outsidePatients(ward) {
  const ids = new Set(effectiveRows(ward.plan).map(item => item.departmentId));
  const count = census().totals.filter(item => ids.has(item.departmentId)).reduce((sum, item) => sum + item.outside, 0);
  if (!count) return '';
  // Use only charts the clinician is already responsible for. A shared
  // allocation does not grant access to the receiving ward's directory.
  const patients = app.records().filter(record => {
    if (record.restricted || record.patient.location?.setting !== 'Inpatient' || !record.patient.location.bed) return false;
    const id = treatingId(record), host = wardData(wardOf(record.patient.location.ward)?.id);
    return ids.has(id) && host && !effectiveRows(host.plan).some(item => item.departmentId === id)
      && record.encounters.some(stay => stay.type === 'Inpatient' && stay.status === 'Active' && stay.responsibleUserId === app.state.currentUser.id);
  });
  const label = h(t('Outside allocation')) + ' ' + count;
  if (!patients.length) return `<span class="badge amber">${label}</span>`;
  return `<details class="capacity-away"><summary>${label} · ${h(t('My patients'))} ${patients.length}</summary>${patients.map(({ patient }) =>
    `<div class="row wrap"><button class="source-link" data-patient="${h(patient.id)}">${h(patient.name)}</button>${r(patient.location.ward)} · ${h(t('Bed {number}', { number: patient.location.bed }))}</div>`).join('')}</details>`;
}
export function capacityPanel(wardId, planActions = '') {
  const ward = wardData(wardId);
  if (!ward) return '';
  const show = ward.rows.length > 1 || ward.rows.some(row => row.overflow) || !ward.plan.automatic;
  const temporary = ward.counts.temporary;
  const edit = canManageBeds(app.state.currentUser, ward.owner) ? allocationButton(wardId) : '';
  const actions = planActions + edit;
  const outside = outsidePatients(ward);
  if (!show && !temporary && !actions && !outside) return '';
  const active = effectiveRows(ward.plan) !== ward.plan.rows;
  return `<div class="ward-capacity"><div class="row wrap">
    ${show ? `<strong>${h(t('In use / planned'))}</strong><button class="text-button" data-ward-service="" aria-pressed="${!app.state.bedService}">${h(t('All departments'))}</button>` : ''}
    ${outside}${temporary ? `<span class="badge teal">${h(t('Temporary beds'))} +${temporary}</span>` : ''}
    ${active ? `<span class="badge neutral">${h(t('Temporary allocation'))} · ${r(ward.plan.override.to)}</span>` : ''}
    ${actions ? `<div class="row wrap ward-capacity-actions">${actions}</div>` : ''}</div>
    ${show ? usageTable(ward.rows, true) : ''}</div>`;
}
export function bedService(ward, bed, masked) {
  const data = wardData(ward.id);
  const record = data && !masked && bed.patient && app.records().find(item => item.patient.id === bed.patient.id);
  const id = record && treatingId(record);
  const reserved = data && effectiveRows(data.plan).find(item => item.protectedBeds.includes(bed.number));
  const outside = id && data && !effectiveRows(data.plan).some(item => item.departmentId === id);
  const title = [id && recordText(unit(id)), outside && t('Outside allocation'), reserved && t('Protected for {department}', { department: recordText(unit(reserved.departmentId)) }), bed.temporary && t('Temporary bed')].filter(Boolean).join(' · ');
  const tag = [bed.temporary && '+', reserved && '◆', id && (outside ? '↗ ' : '') + code(id)].filter(Boolean).join(' ');
  return { title, tag, outside, muted: Boolean(id && app.state.bedService && data?.rows.some(row => row.departmentId === app.state.bedService) && id !== app.state.bedService) };
}
export function capacityReport(history) {
  const data = census();
  if (!data) return '';
  const wards = data.wards.filter(ward => ward.rows.some(row => row.overflow || row.usedGeneral > row.general || row.usedIntensive > row.intensive));
  return `<section class="panel"><div class="panel-header"><h2>${h(t('In use / planned'))}</h2></div>
    ${usageTable(data.totals)}
    <p class="panel-body small muted">${h(t('Ward excess is summed without offsetting unused beds elsewhere. Outside allocation counts patients in wards with no beds planned for their department.'))}</p></section>
    ${wards.map(ward => `<section class="panel"><div class="panel-header"><h2>${r(wardById(ward.wardId).label)}</h2></div>${usageTable(ward.rows)}</section>`).join('')}
    ${history?.length ? `<section class="panel"><div class="panel-header"><h2>${h(t('Capacity history · last 100 changes'))}</h2></div>${history.map(point => `<details class="panel-body"><summary>${h(app.stamp(point.at))} · ${h(t('Over plan by ward'))} +${point.totals.reduce((sum, row) => sum + row.overflow, 0)}</summary>${usageTable(point.totals)}</details>`).join('')}</section>` : ''}`;
}

let serial = 0;
function allocationRow(row = {}) {
  const id = 'allocation-unit-' + ++serial;
  const count = (key, label) => field(label, `<input type="number" min="0" step="1" value="${row[key] || 0}" data-count="${key}" required/>`);
  return `<div class="allocation-row">${field('Treating department', searchableSelect(id, 'Treating department', [['', h(t('Choose'))], ...options()], row.departmentId || '', 'required'))}
    ${count('intensive', 'Intensive care')}${count('general', 'General beds')}
    ${field('Protected beds', `<input data-protected placeholder="11, 12" value="${h((row.protectedBeds || []).join(', '))}"/>`)}
    <button class="text-button" type="button" data-remove-allocation>${h(t('Remove'))}</button></div>`;
}
function showAllocation(id) {
  const { plan, counts } = wardData(id), range = plan.override;
  const group = rows => `<div data-allocations>${rows.map(allocationRow).join('')}${addButton('Add department', 'data-add-allocation')}</div>`;
  const date = (key, label) => field(label, `<input type="date" name="${key}" required value="${range?.[key] || today()}"/>`);
  app.openDialog('Bed allocation', `<form id="allocation-form" class="stack" data-ward="${h(id)}" data-version="${plan.version}">
    <strong>${r(wardById(id).label)} · ${h(t('Intensive care'))} ${counts.intensive} · ${h(t('General beds'))} ${counts.general}</strong>
    <p class="small muted">${h(t('Leave protected beds empty to share freely. Enter bed numbers separated by commas to require manager approval for other departments.'))}</p>
    ${plan.automatic ? '' : `<label class="row"><input type="checkbox" name="automatic"/>${h(t('Restore default allocation'))}</label>`}
    <fieldset class="stack" data-custom-plan>
    ${group(plan.rows)}
    <label class="row"><input type="checkbox" name="temporary" ${range ? 'checked' : ''}/>${h(t('Temporary allocation'))}</label>
    <fieldset class="stack" ${range ? '' : 'hidden disabled'}><div class="field-grid">${date('from', 'From')}${date('to', 'To')}</div>${group(range?.rows || plan.rows)}</fieldset></fieldset>
    ${errorBox()}</form>`, footer('allocation-form', 'Save'), 'Ward beds');
}
export function installCapacity(context) {
  app = context;
  app.root.addEventListener('click', event => {
    const button = event.target.closest('[data-ward-service],[data-allocation]');
    if (!button) return;
    if (button.dataset.allocation) return showAllocation(button.dataset.allocation);
    app.state.bedService = button.dataset.wardService;
    app.render();
  });
  app.root.addEventListener('change', event => { if (event.target.id === 'ward-filter') app.state.bedService = ''; }, true);
  app.dialog.addEventListener('change', event => {
    const service = app.dialog.querySelector('#treating-unit');
    if (event.target.id === 'treating-unit') service.dataset.picked = 'true';
    if (event.target.matches('#adt-ward,#ed-ward') && service && !service.dataset.picked && !service.closest('.bed-service').dataset.previousUnit) {
      service.value = hostDepartment(event.target.value)?.id || '';
      refreshSearchSelect(service);
    }
    const transfer = event.target.id === 'adt-ward' && service && !service.dataset.picked && event.target.closest('#adt-transfer-form');
    if (transfer) {
      service.value = (service.type === 'hidden' ? stepDownDepartment : receivingDepartment)(transfer.dataset.previousWard, event.target.value) || service.closest('.bed-service').dataset.previousUnit;
      if (service.type === 'hidden') service.previousElementSibling.innerHTML = r(unit(service.value));
      else refreshSearchSelect(service);
    }
    if (event.target.matches('#adt-ward,#adt-bed,#ed-ward,#ed-bed,#treating-unit,#bed-from')) placementNote();
    if (event.target.matches('#allocation-form [name=automatic]')) {
      const fieldset = event.target.form.querySelector('[data-custom-plan]');
      fieldset.disabled = fieldset.hidden = event.target.checked;
    }
    if (event.target.matches('#allocation-form [name=temporary]')) {
      const fieldset = event.target.form.querySelector('[data-custom-plan] fieldset');
      fieldset.disabled = fieldset.hidden = !event.target.checked;
    }
  });
  app.dialog.addEventListener('click', event => {
    const button = event.target.closest('[data-remove-allocation],[data-add-allocation]');
    if (!button) return;
    if (button.hasAttribute('data-remove-allocation')) button.closest('.allocation-row').remove();
    else { button.insertAdjacentHTML('beforebegin', allocationRow()); upgradeSearchSelects(button.parentElement); }
  });
  app.dialog.addEventListener('submit', event => {
    const form = event.target;
    if (form.id !== 'allocation-form') return;
    event.preventDefault();
    const read = group => [...group.querySelectorAll('.allocation-row')].map(row => ({
      departmentId: row.querySelector('select').value,
      general: Number(row.querySelector('[data-count=general]').value),
      intensive: Number(row.querySelector('[data-count=intensive]').value),
      protectedBeds: row.querySelector('[data-protected]').value.split(',').map(value => value.trim()).filter(Boolean),
    }));
    const [normal, temporary] = form.querySelectorAll('[data-allocations]');
    const override = form.elements.temporary.checked ? { from: inputValue(form.elements.from), to: inputValue(form.elements.to), rows: read(temporary) } : null;
    const allocation = form.elements.automatic?.checked ? { automatic: true } : { rows: read(normal), override };
    app.saveChange('wards/' + encodeURIComponent(form.dataset.ward) + '/allocation', { expectedVersion: Number(form.dataset.version), ...allocation }, 'Bed allocation saved.', { method: 'PUT', errorId: 'dialog-error' });
  });
}
