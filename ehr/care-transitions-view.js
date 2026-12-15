import { dischargeDelayReasons } from './patient-case.js';
import { t, recordText } from './i18n.js';
import { getDemoNow, isCurrentMedication } from './model.js';
import { departments, canReadWard, canReadWardPatient } from './wards.js';
import { consultationFieldInputs, readConsultationFields, openReferrals, referralLabel } from './referrals.js';
import { staffPicker } from './staff-search.js';
import { h, r, field, select, searchableSelect, input, footer, errorBox, value, decimal, decimalInput, sectionHeader, richText, actionMenu } from './views.js';
import { activeEncounter } from './adt.js';

let app;
const data = () => app.state.careTransitions || { rows: [], flow: { today: [], tomorrow: [], barriers: [], awaitingAdmissions: [], scheduled: [] } };
const canOrder = () => ['doctor', 'resident'].includes(app.state.currentUser?.role);
const people = () => app.state.demoUsers.filter(person => ['doctor', 'resident', 'nurse'].includes(person.role));
const recordOf = id => app.records().find(record => record.patient.id === id);
const stamp = entry => entry ? `${h(entry.by)} · ${app.stamp(entry.at)}` : '–';
export const flowButton = () => `<button class="text-button" data-care-flow>${h(t('Patient flow'))}</button>`;
export function transitionsBlock() {
  if (!app || app.state.role !== 'clinician') return '';
  const rows = data().rows.filter(row => row.patientId === app.state.patientId), buttons = ['Transfer', 'Level change', 'Aftercare', 'Discharge delay', 'Pending result', 'Follow-up'].map(kind => `<button class="text-button" data-care-transition-new="${kind}">${h(t(kind))}</button>`).join('');
  // Starting a transition, the readiness check and transport are occasional, so they share one menu instead of three rows of buttons.
  return sectionHeader('Transitions and follow-up', actionMenu(`${canOrder() ? buttons : ''}<button class="text-button" data-care-readiness>${h(t('Discharge readiness'))}</button><button class="text-button" data-transport-calendar>${h(t('Transport calendar'))}</button>`)) + `<div class="stack">${rows.map(row => `<button class="encounter-item" data-care-transition="${h(row.id)}"><span class="encounter-heading"><strong>${h(t(row.kind))}</strong><span>${h(t(row.resultReady && row.status === 'Active' ? 'Response received' : row.status))}</span></span><span>${h(row.reason)}</span><small>${stamp(row.requested)}</small></button>`).join('') + bookedFollowUp(app.state.patientId) || `<p class="small muted">${h(t('No transitions or follow-ups recorded.'))}</p>`}</div>`;
}
// Follow-up booked elsewhere in the record, listed read-only: future appointments, imaging and laboratory orders scheduled
// after now, and outpatient referrals not yet booked.
function bookedFollowUp(patientId) {
  const state = app.state, later = time => Date.parse(time) > Date.parse(getDemoNow()), mine = rows => (rows || []).filter(row => row.patientId === patientId);
  const rows = [
    ...mine(state.outpatient?.appointments).filter(item => item.status === 'Booked' && later(item.start)).map(item => [[t('Appointment'), recordText(item.clinic || ''), recordText(item.visitType || '')].filter(Boolean).join(' · '), item.status, item.start]),
    ...[...mine(state.imagingOrders), ...mine(state.orders)].filter(order => order.status !== 'cancelled' && later(order.scheduledAt)).map(order => [recordText(order.label), 'Scheduled', order.scheduledAt]),
    ...openReferrals(state.referrals, { patientId }).map(item => [recordText(referralLabel(item)), item.status, item.createdAt]),
  ].toSorted((a, b) => Date.parse(a[2]) - Date.parse(b[2]));
  return rows.map(([label, status, time]) => `<div class="encounter-item"><span class="encounter-heading"><strong>${h(label)}</strong><span>${h(t(status))}</span></span><small>${app.stamp(time)}</small></div>`).join('');
}
function newTransition(kind) {
  const record = recordOf(app.state.patientId), advanced = ['Transfer', 'Level change', 'Aftercare'].includes(kind), orders = app.state.orders.filter(order => order.patientId === record.patient.id && order.status !== 'cancelled');
  const wards = [['', '–'], ...departments.flatMap(department => department.wards.map(ward => [ward.label, r(ward.label)]))];
  const body = kind === 'Follow-up' ? '' : advanced ? `${kind === 'Aftercare' ? field('Receiving care provider', input('flow-destination', 'Receiving care provider', '')) : field('Receiving ward', searchableSelect('flow-destination', 'Receiving ward', wards, record.patient.location.ward))}${kind !== 'Aftercare' ? field('Bed', input('flow-bed', 'Bed', record.patient.location.bed || '')) : ''}${kind !== 'Aftercare' ? field('Care level', select('flow-level', 'Care level', [['', '–'], ['0', h(t('General care'))], ...[1, 2, 3].map(level => [String(level), h(t('Intensive care level {level}', { level }))])], '')) + `${field('Monitoring interval (hours)', input('flow-monitor', 'Monitoring interval (hours)', '', decimalInput))}` : ''}${staffPicker('flow-receiver', 'Receiving colleague', people(), null)}${field('Medical handover', '<textarea id="flow-medical" maxlength="4000" rows="3" required></textarea>')}${field('Nursing handover', '<textarea id="flow-nursing" maxlength="4000" rows="3"></textarea>')}${kind === 'Aftercare' ? `<label class="check-row"><input id="flow-transport" type="checkbox"/>${h(t('Transport required'))}</label>${consultationFieldInputs({ state: app.state, r }, 'Aftercare')}` : ''}` : `${kind === 'Pending result' ? field('Pending laboratory order', searchableSelect('flow-order', 'Pending laboratory order', orders.map(order => [order.id, `${r(order.label)} · ${h(order.id)}`]))) : field('Discharge delay category', select('flow-delay-reason', 'Discharge delay category', dischargeDelayReasons.map(reason => [reason, h(t(reason))]))) + app.timeField('flow-delayed-since', 'Expected departure', new Date(Math.max(Date.parse(record.encounters.find(item => item.status === 'Active')?.start || getDemoNow()), Date.parse(getDemoNow()) - 86400000)).toISOString())}${staffPicker('flow-owner', 'Responsible doctor', people().filter(person => ['doctor', 'resident'].includes(person.role)), app.state.currentUser.id, { required: true })}${app.timeField('flow-due', 'Review due', new Date(Date.parse(getDemoNow()) + 86400000).toISOString())}`;
  app.openDialog(kind, `<form id="flow-request-form" class="stack" data-kind="${kind}">${app.patientIdentity(record.patient)}${field(kind === 'Follow-up' ? 'Follow-up instruction' : 'Reason', '<textarea id="flow-reason" maxlength="1000" required rows="2"></textarea>')}${body}${errorBox()}</form>`, footer('flow-request-form', 'Save'), 'Transitions and follow-up');
}
function showTransition(id) {
  const row = data().rows.find(row => row.id === id), record = recordOf(row.patientId), open = row.status === 'Accepted', followUp = ['Discharge delay', 'Pending result'].includes(row.kind), responsible = row.responsibleId === app.state.currentUser.id;
  const medicines = record.medications.filter(isCurrentMedication), tasks = app.state.tasks.filter(task => task.patientId === row.patientId && task.status === 'open');
  const reconciliation = open ? `<fieldset><legend>${h(t('Continue medications, tasks, orders and restrictions'))}</legend><p class="small muted">${h(t('Untick only the orders that should stop. Every current order must be reviewed.'))}</p>${medicines.map(med => `<label class="check-row"><input name="flow-med" value="${h(med.id)}" type="checkbox" checked/>${r(med.name)} ${r(med.dose)} · ${r(med.route)} · ${r(med.frequency)}${med.infusion ? ` · ${med.infusion.rate} ${h(med.infusion.unit)}` : ''}</label>`).join('')}${tasks.map(task => `<label class="check-row"><input name="flow-task" value="${h(task.id)}" type="checkbox" checked/>${r(task.label)} · ${app.stamp(task.dueAt)}</label>`).join('')}${(record.transitionReview || []).map(item => `<label class="check-row"><input name="flow-order" value="${h(item.id)}" type="checkbox" checked ${item.kind === 'limits' ? 'disabled' : ''}/>${({ service: () => r(item.label), diet: () => h(t('Diet order')), isolation: () => `${h(t('Isolation'))}: ${h(t(item.label))}`, limits: () => `${h(t('Treatment limitations'))}: ${h(item.label)}` })[item.kind]()}</label>`).join('')}<label class="check-row"><input id="flow-confirm" type="checkbox" required/>${h(t('I reviewed the current treatment and receiving plan.'))}</label></fieldset>` : '';
  const actionForm = open || followUp && row.status === 'Active' && responsible ? `<form id="flow-action-form" class="stack" data-id="${h(id)}">${reconciliation}${followUp ? field('Follow-up plan', '<textarea id="flow-followup" rows="3" maxlength="1000" required></textarea>') : ''}${errorBox()}<button type="submit" class="primary-button" ${row.kind === 'Pending result' && !row.resultReady ? 'disabled' : ''}>${h(t(followUp ? 'Acknowledge and record follow-up' : 'Confirm transfer and reconciliation'))}</button></form>` : errorBox();
  const pack = row.package, details = pack ? `<details><summary>${h(t('Clinical handover package'))}</summary><p>${app.stamp(pack.at)} · ${h(t(pack.careProfile))} · ${r(pack.location.ward || '')}</p>${pack.latestVitals ? `<p>${h(t('Latest observations'))}: ${app.stamp(pack.latestVitals.time)}</p>` : ''}${pack.medications.length ? `<p><strong>${h(t(row.kind === 'Aftercare' ? 'Medications at discharge' : 'Current medications'))}</strong></p>` : ''}${pack.medications.map(med => `<p>${r(med.name)} ${r(med.dose)} · ${r(med.route)} · ${r(med.frequency)}${med.infusion ? ` · ${med.infusion.rate} ${h(med.infusion.unit)}` : ''}</p>`).join('')}<p>${h(t('Fluid entries'))}: ${pack.fluidEntries.length}</p>${pack.notes.map(note => `<details><summary>${r(note.title)} · ${app.stamp(note.time)}</summary>${richText(note.body)}</details>`).join('')}</details>` : '';
  app.openDialog(row.kind, `${app.patientIdentity(record.patient)}<p><strong>${h(t(row.status))}</strong> · ${h(row.reason)}</p><p>${h(t('Ordered'))}: ${stamp(row.requested)}<br>${h(t('Accepted'))}: ${stamp(row.accepted)}<br>${h(t('Completed'))}: ${stamp(row.completed)}</p>${row.targetWard ? `<p>${h(t('Destination'))}: ${r(row.targetWard)} ${h(row.targetBed || '')}</p>` : ''}${row.monitoringHours ? `<p>${h(t('Monitoring interval (hours)'))}: ${row.monitoringHours}</p>` : ''}${row.careLevel !== null && row.careLevel !== undefined ? `<p>${h(t('Care level'))}: ${row.careLevel === 0 ? h(t('General care')) : h(t('Intensive care level {level}', { level: row.careLevel }))}</p>` : ''}${row.responsible ? `<p>${h(row.responsible)} · ${app.stamp(row.dueAt)}</p>` : ''}${row.resultReady ? `<p class="badge teal">${h(t('Response received'))}</p>` : ''}${Object.entries(row.fields || {}).map(([label, entry]) => `<p>${r(label)}: ${typeof entry === 'number' ? app.num(entry) : h(typeof entry === 'boolean' ? t(entry ? 'Yes' : 'No') : entry)}</p>`).join('')}${row.handover ? richText(row.handover) : ''}${row.nursingHandover ? richText(row.nursingHandover) : ''}${details}${actionForm}`, `${row.status === 'Requested' && (!row.receivingUserId || row.receivingUserId === app.state.currentUser.id) ? `<button class="primary-button" data-care-transition-accept="${h(id)}">${h(t('Accept handover'))}</button>` : ''}`, 'Transitions and follow-up');
}
function readiness() {
  const record = recordOf(app.state.patientId), encounter = record.encounters.find(item => item.id === app.state.encounterId) || activeEncounter(record), pending = (record.careTransitions || []).filter(row => row.kind === 'Pending result' && row.status === 'Active');
  // Each item links to where it is resolved: the summary editor, the handover that records medication reconciliation, pending responses, aftercare.
  const summary = record.dischargeDocuments.find(doc => !doc.external && doc.encounterId === encounter?.id && doc.kind === 'epicrisis'), transitions = record.careTransitions || [];
  const handover = transitions.findLast(row => ['Transfer', 'Level change', 'Aftercare'].includes(row.kind) && ['Requested', 'Accepted'].includes(row.status)), aftercare = transitions.findLast(row => row.kind === 'Aftercare');
  const link = (attribute, label) => attribute ? ` <button class="text-button" ${attribute}>${h(t(label))}</button>` : '';
  const checks = [
    ['Signed discharge summary', summary?.status === 'Signed', summary ? link(`data-epi-open="${h(summary.id)}"`, 'Open') : canOrder() ? link('data-epi-new="epicrisis"', 'Prepare discharge summary') : ''],
    ['Medication reconciliation recorded', transitions.some(row => row.reconciliation), handover ? link(`data-care-transition="${h(handover.id)}"`, 'Open') : canOrder() ? link('data-care-transition-new="Aftercare"', 'Aftercare') : ''],
    ['Pending responses assigned', app.state.orders.filter(order => order.patientId === record.patient.id && order.status !== 'cancelled' && !app.state.labResults.some(result => result.orderId === order.id && ['Released', 'Amended'].includes(result.status))).every(order => pending.some(row => row.orderId === order.id)), canOrder() ? link('data-care-transition-new="Pending result"', 'Pending result') : ''],
    ['Aftercare handover accepted', transitions.some(row => row.kind === 'Aftercare' && ['Accepted', 'Completed'].includes(row.status)), aftercare ? link(`data-care-transition="${h(aftercare.id)}"`, 'Open') : canOrder() ? link('data-care-transition-new="Aftercare"', 'Aftercare') : ''],
  ];
  app.openDialog('Discharge readiness', `${app.patientIdentity(record.patient)}${checks.map(([label, done, action]) => `<p>${h(t(label))}: ${h(t(done ? 'Recorded' : 'Review required'))}${done ? '' : `<span class="print-hide">${action}</span>`}</p>`).join('')}<p>${h(t('Running infusions'))}: ${record.medications.filter(med => isCurrentMedication(med) && med.infusion).map(med => h(med.name)).join(', ') || '–'}</p>`, `<button class="secondary-button" data-care-print>${h(t('Print'))}</button>`);
}
// unit: '' for the whole hospital, 'department:<id>' or a ward label. Rows without a ward (emergency patients) always show.
function showFlow(unit = app.state.flowUnit || '') {
  const flow = data().flow, inpatient = departments.filter(department => !department.emergency);
  const department = inpatient.find(item => unit === `department:${item.id}`), wards = department ? department.wards.map(ward => ward.label) : [unit];
  const wardOf = item => item.ward || recordOf(item.patientId)?.patient.location.ward;
  const shown = item => {
    if (unit && wardOf(item) && !wards.includes(wardOf(item))) return false;
    if (item.ward) return canReadWard(app.state.currentUser, departments.flatMap(department => department.wards).find(ward => ward.label === item.ward)?.id);
    const record = recordOf(item.patientId);
    return record && canReadWardPatient(app.state.currentUser, record);
  };
  const units = [['', h(t('Whole hospital'))], ...inpatient.flatMap(item => [[`department:${item.id}`, r(item.label)], ...item.wards.map(ward => [ward.label, `– ${r(ward.label)}`])])];
  const lists = Object.fromEntries(['today', 'tomorrow', 'barriers', 'awaitingAdmissions', 'scheduled'].map(key => [key, (flow[key] || []).filter(shown)]));
  app.openDialog('Patient flow', field('Ward or department', searchableSelect('flow-unit', 'Ward or department', units, unit)) + ['today', 'tomorrow', 'barriers', 'scheduled', 'awaitingAdmissions'].map(key => `<h3>${h(t(({ today: 'Discharges today', tomorrow: 'Discharges tomorrow', barriers: 'Discharge barriers', scheduled: 'Scheduled admissions', awaitingAdmissions: 'Awaiting admission' })[key]))} (${lists[key].length})</h3>${lists[key].map(item => `<p><button class="source-link" data-patient="${h(item.patientId)}">${h(recordOf(item.patientId)?.patient.name || item.patientId)}</button> · ${item.delayReason ? h(t(item.delayReason)) + ': ' : ''}${h(item.reason || '')}${item.plannedDischarge ? ' · ' + app.stamp(item.plannedDischarge) : ''}${item.excessDays !== undefined ? ' · ' + h(t('Delay days: {days}', { days: app.num(item.excessDays) })) : ''}${item.from ? ` · ${r(item.ward)} · ${h(t('Bed {bed}', { bed: item.bed }))} · ${app.date(item.from)}` : ''}</p>`).join('')}`).join(''), `<button class="secondary-button" data-care-print>${h(t('Print'))}</button>`, undefined, showFlow);
}
export function installCareTransitions(context) {
  app = context;
  const click = event => {
    const target = event.target.closest('[data-care-transition-new], [data-care-transition], [data-care-transition-accept], [data-care-flow], [data-care-readiness], [data-care-print]');
    if (!target) return;
    if (target.dataset.careTransitionNew) return newTransition(target.dataset.careTransitionNew);
    if (target.dataset.careTransition) return showTransition(target.dataset.careTransition);
    if (target.hasAttribute('data-care-flow')) return showFlow();
    if (target.hasAttribute('data-care-readiness')) return readiness();
    if (target.hasAttribute('data-care-print')) return print();
    if (target.dataset.careTransitionAccept) { const row = data().rows.find(item => item.id === target.dataset.careTransitionAccept); return app.saveChange(`care-transitions/${row.id}/accept`, { expectedVersion: row.version }, 'Handover accepted.', { errorId: 'dialog-error', afterSave: () => showTransition(row.id) }); }
  };
  app.root.addEventListener('click', click); app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('change', event => { if (event.target.id === 'flow-unit') { app.state.flowUnit = event.target.value; showFlow(); } });
  app.dialog.addEventListener('submit', event => {
    const form = event.target;
    if (!['flow-request-form', 'flow-action-form'].includes(form.id)) return;
    event.preventDefault();
    if (form.id === 'flow-request-form') {
      const kind = form.dataset.kind, advanced = ['Transfer', 'Level change', 'Aftercare'].includes(kind);
      const body = { patientId: app.state.patientId, kind, reason: value('flow-reason'), ...(kind === 'Follow-up' ? {} : advanced ? { targetWard: value('flow-destination') || null, targetBed: value('flow-bed') || null, ...(value('flow-level') ? { careLevel: Number(value('flow-level')) } : {}), ...(value('flow-monitor') ? { monitoringHours: decimal(value('flow-monitor')) } : {}), receivingUserId: value('flow-receiver') || null, handover: value('flow-medical'), nursingHandover: value('flow-nursing'), transportRequired: app.dialog.querySelector('#flow-transport')?.checked || false, ...(kind === 'Aftercare' ? { fields: readConsultationFields(app.state, app.dialog, 'Aftercare') } : {}) } : { responsibleId: value('flow-owner'), dueAt: app.readInputTime('#flow-due'), ...(kind === 'Pending result' ? { orderId: value('flow-order') } : { delayReason: value('flow-delay-reason'), delayedSince: app.readInputTime('#flow-delayed-since') }) }) };
      return app.saveChange('care-transitions', body, 'Transition or follow-up recorded.', { errorId: 'dialog-error' });
    }
    const row = data().rows.find(row => row.id === form.dataset.id), record = recordOf(row.patientId), followUp = ['Pending result', 'Discharge delay'].includes(row.kind);
    const keep = name => [...form.querySelectorAll(`[name="${name}"]:checked`)].map(input => input.value), medicines = keep('flow-med'), tasks = keep('flow-task'), orders = keep('flow-order');
    return app.saveChange(`care-transitions/${row.id}/complete`, { expectedVersion: row.version, ...(followUp ? { followUp: value('flow-followup') } : { continueMedicationIds: medicines, stopMedicationIds: record.medications.filter(isCurrentMedication).map(med => med.id).filter(id => !medicines.includes(id)), continueTaskIds: tasks, stopTaskIds: app.state.tasks.filter(task => task.patientId === row.patientId && task.status === 'open').map(task => task.id).filter(id => !tasks.includes(id)), continueOrderIds: orders, stopOrderIds: (record.transitionReview || []).map(item => item.id).filter(id => !orders.includes(id)), reconciled: app.dialog.querySelector('#flow-confirm').checked }) }, 'Transition or follow-up completed.', { errorId: 'dialog-error' });
  });
}
