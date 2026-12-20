import { sample } from './catalogue-data.js';
import { queueSearch, queueSearchPages, cancelSearch } from './catalogue-client.js';
import { rememberChoice } from './catalogue-pickers.js';
// Round 2 orders (r5), browser: the unified "New order" catalogue, the cross-type order list with comments,
// service orders, order sets, consilia, catalogue editors, Tasks blocks, barcode labels and scanning.
import { serviceChoices, imagingChoices } from './demo-catalogues.js';
import { t, recordText, getLanguage } from './i18n.js';
import { getDemoNow, tallinnDate, addDays, tests, labRouteFor, orderGroups, bloodCountPanels, panelForAnalyte, catalogueTest, referenceOnlyLab, addOnTests, orderTestIds, searchFormulary } from './model.js';
import { getStaffItems, labDestination } from './staff.js';
import { staffPicker, staffPickerValues } from './staff-search.js';
import { staff, defaultNurse } from './care-teams.js';
import { canAdmit, activeEncounter, pendingResultOwner } from './adt.js';
import { isAnaesthetist, needsAnaesthetist } from './or-icu.js';
import { barcodeSvg, readScan } from './barcode.js';
import { showForms, showNew as showNewForm } from './forms.js';
import { plainText } from './rich-text.js';
import {
  monitoringKind, monitoringHours, orderCatalogue, orderSection, orderBrowseGroup, searchCatalogue, orderCatalogues, patientOrders, orderKinds, orderKindLabels, canOrderServices, canOrderService, fillsService, approversOf,
  closedServiceStatuses, functionalMeasurements, servicePriorities, formFields, listOf, fillTemplate, stayPlaceholders, latestInpatientStay, bedCatalogueKeys, bookOf, studiesOf, imagingStudyOf, orderSetPlan, orderSetStudies, prerequisites, isEcg, ecgRhythms, isEcho, sedationLevels, isProcedure, isProcedureStudy, joinsConsilium, canRecordMdtDecision,
} from './orders.js';
import { imagingModalities, imagingRegions, showImagingComposer, asksPregnancy, pregnancyStatuses, showImagingOrder } from './radiology.js';
import { richText, h, r, icon, addButton, menuItem, field, scanField, select, searchableSelect, cancel, footer, errorBox, showError, value, decimal, decimalInput, surgicalSpecimenText } from './views.js';
import { studyTimeFields, readStudyTime, studyAnswerRows, prerequisiteFields, readPrerequisites, studySchedulingButton } from './study-scheduling.js';
import { hospitals } from './wards.js';
import { allows, fieldAccessLevel, isNurse, isCareAssistant } from './permissions.js';
import { canNurse, deviceType, demoDevice } from './nursing.js';
import { canWrite as canWriteSpecialty } from './specialties.js';
import { enabledScores } from './scores.js';
import { orderLifecycle } from './order-context.js';
import { releasedStatuses, resultOwner } from './lab-results.js';
import { refersAllied, canRefer } from './referrals.js';

let app = null;
const state = () => app.state;
const config = () => state().orderConfig;
const user = () => state().currentUser;
const record = () => app.record();
const people = () => state().demoUsers?.length ? state().demoUsers : staff;
const statusBadge = status => `<span class="badge ${['Done', 'Released', 'Answered', 'Completed', 'Admitted', 'Finished', 'Signed', 'Issued', 'Phoned'].includes(status) ? 'teal' : ['Cancelled', 'Declined', 'No-show'].includes(status) ? 'neutral' : 'amber'}">${r(status)}</span>`;
const orderData = () => ({ records: app.records(), orders: state().orders, staffUpdates: state().staffUpdates, imagingOrders: state().imagingOrders, referrals: state().referrals, operations: state().orIcu?.operations || [], appointments: state().outpatient?.appointments || [], serviceOrders: state().serviceOrders, consilia: state().consilia, bedBookings: state().bedBookings });
const currentEncounter = current => (current.encounters.find(item => item.id === state().encounterId) || activeEncounter(current) || current.encounters[0]).id;
const encounterSelect = (id, current) => field('Encounter', searchableSelect(id, 'Encounter', current.encounters.map(item => [item.id, r(item.label)]), currentEncounter(current)));
const nameOf = id => people().find(person => person.id === id)?.name || id;

export function orderReuseNotice(source) {
  return `<div class="order-reuse-notice" data-order-reuse ${source.id ? `data-source-order-id="${h(source.id)}"` : ''}><p class="small"><strong>${h(t('Reused from'))}:</strong> ${h(source.label || source.id)}${source.id ? ` · ${h(source.id)}` : ''}${source.at ? ` · ${app.stamp(source.at)}` : ''}${source.by ? ` · ${h(source.by)}` : ''}</p><p class="small muted">${h(t('Review the selection, timing and indication for this patient. Previous safety answers are not reused.'))}</p><label class="check-row"><input type="checkbox" id="order-reuse-reviewed" required/>${h(t('I reviewed the reused order for this patient.'))}</label></div>`;
}

export function renderOrderLifecycle(kind, order, workItem = {}, { linkResult = false } = {}) {
  if (!app || !order) return '';
  const update = state().staffUpdates.find(item => item.id === workItem.id && item.patientId === order.patientId) || {};
  const result = kind === 'laboratory' ? state().labResults?.find(item => item.orderId === order.id && item.patientId === order.patientId) : state().imagingReports?.find(item => item.id === workItem.id);
  const status = patientOrders(order.patientId, orderData()).find(item => item.kind === kind && item.id === order.id)?.status || order.status;
  const patientRecord = app.records().find(item => item.patient.id === order.patientId), stay = patientRecord?.encounters.find(item => item.id === order.encounterId);
  const reviewer = kind === 'laboratory' && result ? resultOwner(result, { orders: state().orders, records: app.records(), careTransitions: state().careTransitions }) : null;
  const lifecycle = orderLifecycle(kind, order, { workItem, update, result, status, reviewer, acknowledgements: state().acknowledgements || [], notifications: state().outbox || [], inpatient: stay ? stay.type === 'Inpatient' && stay.status === 'Active' : Boolean(patientRecord && activeEncounter(patientRecord, 'Inpatient')) });
  const openResult = linkResult && kind === 'laboratory' && releasedStatuses.includes(result?.status)
    ? `<button class="secondary-button" data-text-result="${h(result.id)}">${h(t('Open result'))}</button>` : '';
  return `<section class="order-lifecycle" data-order-lifecycle><h3>${h(t('Recorded order lifecycle'))}</h3>${lifecycle.steps.length ? `<ol class="order-lifecycle-list">${lifecycle.steps.map(item => `<li><strong>${r(item.label)}</strong> · ${app.stamp(item.at)}${item.by ? ` · ${h(item.by)}` : ''}${item.reason ? `<p class="small">${r(item.reason)}</p>` : ''}</li>`).join('')}</ol>` : `<p class="small muted">${h(t('No recorded transition timestamps.'))}</p>`}${order.reusedFrom ? `<p class="small" data-order-reuse-source><strong>${h(t('Reused from'))}:</strong> ${r(order.reusedFrom.label)} \u00b7 ${h(order.reusedFrom.id)}${order.reusedFrom.at ? ' \u00b7 ' + app.stamp(order.reusedFrom.at) : ''}${order.reusedFrom.by ? ' \u00b7 ' + h(order.reusedFrom.by) : ''}</p>` : ''}${lifecycle.reason ? `<p><strong>${h(t('Reason'))}:</strong> ${r(lifecycle.reason)}</p>` : ''}<p class="small"><strong>${h(t('Next action'))}:</strong> ${h(t(lifecycle.nextAction))}${lifecycle.nextActor ? ` · ${h(t('Responsible'))}: ${r(lifecycle.nextActor)}` : ''}</p>${openResult}${state().outbox === null ? '' : `<h4>${h(t('Notification status'))}</h4>${lifecycle.notifications.length ? lifecycle.notifications.map(item => `<p class="small">${statusBadge(item.status)} ${r(item.channel)} · ${r(item.event)} · ${h(item.to)} · ${app.stamp(item.at)}</p>`).join('') : `<p class="small muted">${h(t('No notification is linked to this order.'))}</p>`}`}</section>`;
}

export function applyOrders(target, data) {
  Object.assign(target, { orderConfig: data.orderConfig || null, studySlots: data.studySlots || [], studyBusy: data.studyBusy || [], serviceOrders: data.serviceOrders || [], consilia: data.consilia || [], patientForms: data.patientForms || [], orderComments: data.orderComments || [], orderGuides: data.orderGuides || [], outbox: data.outbox || null, bedBookings: data.bedBookings || [], bedPlans: data.bedPlans || [] });
}

// Chart Summary header: New order (the unified catalogue); the order list, forms and labels go in its More menu.
export const orderControls = () => !app || state().role !== 'clinician' || !config() ? '' : canOrderServices(user()) ? addButton('New order', 'data-orders="new"')
  : (canOrderService(user(), ecgService()) ? addButton('ECG', 'data-orders="ecg"') : '') + (canOrderService(user(), interpreterService()) ? addButton('Interpreter', 'data-orders="interpreter"') : '') + (refersAllied(user()) ? addButton('Consultation request', 'data-action="new-referral"') : '')
  // A referrer without the order catalogue (the addiction counsellor) opens the referral form directly.
  + (canRefer(user()) ? addButton('Referral', 'data-action="new-referral"') : '');
// SIM13 1N15: a nurse starts an ECG herself; the order opens at once to record the tracing and mark it done.
const ecgService = () => serviceChoices(config()).find(item => item.label === 'ECG');
const interpreterService = () => serviceChoices(config()).find(item => item.id === 'services-interpreter');
function startEcg() {
  const service = ecgService(), patientId = state().patientId;
  if (!service) return;
  app.saveChange('service-orders', { patientId, encounterId: currentEncounter(app.record()), serviceId: service.id, priority: 'Urgent', plannedAt: null }, 'ECG started: record the tracing.', { afterSave: () => {
    const order = state().serviceOrders.filter(item => item.patientId === patientId && item.serviceId === service.id && item.requesterId === user()?.id && item.status === 'Requested').at(-1);
    if (order) showServiceOrder(order.id);
  } });
}
// Open orders placed on one encounter: cancelling an admission lists them and cancels them with it.
export const openOrdersOf = (patientId, encounterId) => patientOrders(patientId, orderData()).filter(item => item.open && (encounterId === undefined || item.encounterId === encounterId));
// Use the same admission as the form's dates. Never suggest the latest stay on an older visit.
export function employerCertificate() {
  const stay = latestInpatientStay(record());
  if (!stay || stay.id !== state().encounterId || record().patient.age < 18) return '';
  const form = config().forms?.find(item => item.id === 'forms-employer-certificate');
  return form ? menuItem(form.label, 'data-orders="employer"', { glyph: 'plus' }) : '';
}
export const orderTools = () => app && state().role === 'clinician' && config() ? `<button class="secondary-button" data-orders="list">${h(t('Orders'))} <span class="badge neutral">${patientOrders(state().patientId, orderData()).filter(item => item.open).length}</span></button><button class="secondary-button" data-orders="forms">${h(t('Forms'))}</button>${employerCertificate()}<button class="secondary-button" data-orders="labels">${h(t('Wristband and labels'))}</button>` : '';

// ---- The patient's orders across every order type ----
function showOrderList() {
  const filter = state().orderFilter ||= { kind: '', open: 'all', requester: '' };
  const all = patientOrders(state().patientId, orderData());
  const requesters = [...new Set(all.map(item => item.requester).filter(Boolean))].map(name => ({ ...(people().find(person => person.name === name) || { roles: [] }), id: name, name }));
  const shown = all.filter(item => (!filter.kind || item.kind === filter.kind) && (filter.open === 'all' || item.open) && (!filter.requester || item.requester === filter.requester));
  const rows = shown.map(item => `<tr><td><span class="badge neutral">${h(t(orderKindLabels[item.kind]))}</span></td><td><button class="text-button" data-order-detail="${h(item.kind)}|${h(item.id)}">${r(item.label)}</button>${item.labRoute === 'external' ? ` <span class="badge neutral">${h(labDestination(item))}</span>` : ''}${item.priority && !['Routine', 'Elective'].includes(item.priority) ? ` <span class="badge amber">${r(item.priority)}</span>` : ''}<p class="muted small">${h(item.id)}${item.kind === 'laboratory' && state().orders.find(order => order.id === item.id)?.surgicalSpecimen ? `<br>${surgicalSpecimenText(state().orders.find(order => order.id === item.id).surgicalSpecimen)}` : ''}${item.destination ? ` · ${r(item.destination)}` : ''}</p></td><td>${item.time ? app.stamp(item.time) : '–'}</td><td>${statusBadge(item.status)}</td><td>${h(item.requester || '–')}</td></tr>`).join('');
  app.openDialog('Orders', `${app.patientIdentity()}<div class="row wrap orders-filters">${field('Order type', select('orders-kind', 'Order type', [['', h(t('All order types'))], ...orderKinds.map(kind => [kind, h(t(orderKindLabels[kind]))])], filter.kind))}${field('Show', select('orders-open', 'Show', [['open', h(t('Open orders'))], ['all', h(t('All orders'))]], filter.open))}${staffPicker('orders-requester', 'Ordered by', requesters, filter.requester)}<button class="secondary-button" data-scan-open>${h(t('Scan barcode'))}</button></div>${rows ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Type'))}</th><th>${h(t('Order'))}</th><th>${h(t('Time'))}</th><th>${h(t('Status'))}</th><th>${h(t('Ordered by'))}</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="empty">${h(t('No orders match these filters.'))}</p>`}`, canOrderServices(user()) ? addButton('New order', 'data-orders="new"') : '', 'All order types', showOrderList);
}

// A compatible add-on retains the specimen and work item; stale specimens offer no add-on choices.
function addOnControls(order, item) {
  if (!order || !['Collected', 'Specimen received', 'In progress'].includes(item?.status) || !(state().role === 'laboratory' || canOrderServices(user()))) return '';
  const counts = orderGroups.map(panel => ({ ...panel, missing: panel.testIds.filter(id => !orderTestIds(order).includes(id)) })).filter(panel => panel.missing.length);
  const choices = [...counts, ...Object.values(tests).filter(test => catalogueTest(test.id) && !referenceOnlyLab(test.id) && !test.elhr && !panelForAnalyte(test.id))].filter(test => { try { addOnTests(order, test.missing || [test.id], item.collectedAt || item.statusAt, getDemoNow()); return true; } catch { return false; } });
  // L9/RS5: a Gram stain or culture of the same sample (e.g. PD effluent) is its own order and result, linked to the sample already taken.
  const cultures = state().role === 'clinician' && canOrderServices(user()) && item.collectedAt ? Object.keys(tests).filter(id => tests[id].micro && tests[id].specimen === order.specimen && !orderTestIds(order).includes(id)) : [];
  const culture = cultures.length ? `<form id="order-same-sample-form" class="stack" data-id="${h(order.id)}"><strong>${h(t('Order a culture or Gram stain on this sample'))}</strong><div class="choice-list">${cultures.map(id => `<label class="check-row"><input type="checkbox" name="same-sample-test" value="${h(id)}"/>${r(tests[id].label)}</label>`).join('')}</div>${errorBox('same-sample-error')}<button class="secondary-button" type="submit">${h(t('Order on this sample'))}</button></form>` : '';
  if (!choices.length) return culture;
  return `<form id="order-addon-form" class="stack" data-id="${h(order.id)}"><strong>${h(t('Add tests to this specimen'))}</strong><div class="choice-list">${choices.map(test => `<label class="check-row"><input ${bloodCountPanels.some(panel => panel.id === test.id) ? 'type="radio" name="addon-count"' : 'type="checkbox" name="addon-test"'} value="${h(test.missing ? test.missing.join(' ') : test.id)}"/>${test.missing ? r(test.shortLabel) + ' · ' : ''}${r(test.label)}</label>`).join('')}</div>${errorBox('addon-error')}<button class="secondary-button" type="submit">${h(t('Add tests'))}</button></form>${culture}`;
}
// One order of any type: its details, the comment thread of placer and filler, labels and "order again".
export function showOrderDetail(kind, id) {
  const item = patientOrders(state().patientId, orderData()).find(entry => entry.kind === kind && entry.id === id);
  if (!item) return;
  if (kind === 'imaging') return showImagingOrder(id);
  if (kind === 'service') return showServiceOrder(id);
  if (kind === 'consilium') return showConsilium(id);
  const native = { consultation: `data-referral="${h(id)}"`, surgery: `data-or-case="${h(id)}"`, bed: `data-bed-booking="${h(id)}"`, blood: `data-mc-blood="${h(id)}"` }[kind];
  const again = kind === 'laboratory' && canOrderServices(user()) ? `<button class="secondary-button" data-order-again="${h(kind)}|${h(id)}">${h(t('Order again'))}</button>` : '';
  const labOrder = kind === 'laboratory' && state().orders.find(order => order.id === id);
  const rows = [...(labOrder?.studyId ? [['Study', h(labOrder.studyId)], ['Study sponsor', h(labOrder.studySponsor)]] : []), ['Type', h(t(orderKindLabels[kind]))], ['Status', statusBadge(item.status)], ...(item.labRoute === 'external' ? [['Performing laboratory', h(labDestination(item))]] : []), ['Time', item.time ? app.stamp(item.time) : '–'], ['Ordered by', h(item.requester || '–')], ...(item.reason ? [['Cancellation reason', r(item.reason)]] : []), ...(item.repeatOf ? [['Repeat of', `<button class="text-button" data-order-detail="laboratory|${h(item.repeatOf)}">${h(item.repeatOf)}</button>`]] : []), ...(item.repeatedBy ? [['Repeated by', `<button class="text-button" data-order-detail="laboratory|${h(item.repeatedBy)}">${h(item.repeatedBy)}</button>`]] : []), ...(item.accession ? [['Accession number', h(item.accession)]] : [])];
  const specimen = labOrder?.surgicalSpecimen;
  if (labOrder) rows.splice(1, 0, ['Order number', h(labOrder.id)]);
  if (labOrder && state().role === 'clinician') {
    const owner = pendingResultOwner(record(), id);
    if (owner) rows.push(['Pending result', `<button type="button" class="text-button" data-care-transition="${h(owner.id)}">${h(owner.responsible)} · ${app.stamp(owner.dueAt)}</button>`]);
    else if (item.open && ['doctor', 'resident'].includes(user()?.role) && record().encounters.length) {
      rows.push(['Pending result', `<button type="button" class="text-button" data-care-transition-new="Pending result" data-flow-order="${h(id)}">${h(t('Follow up a pending result'))}</button>`]);
    }
  }
  if (specimen) rows.push(['Surgical specimens', surgicalSpecimenText(specimen)]);
  const laboratoryItem = kind === 'laboratory' ? getStaffItems({ role: 'laboratory', records: app.records(), orders: state().orders, staffUpdates: state().staffUpdates }).find(entry => entry.orderId === id && entry.patientId === state().patientId) : null;
  app.openDialog(item.label, `${app.patientIdentity()}<dl class="source-details">${rows.map(([label, content]) => `<dt>${h(t(label))}</dt><dd>${content}</dd>`).join('')}</dl>${labOrder ? renderOrderLifecycle(kind, labOrder, laboratoryItem, { linkResult: true }) : ''}${orderGuides(kind, id)}${commentThread(kind, id)}${labOrder ? addOnControls(labOrder, laboratoryItem) : ''}${errorBox()}`, `${kind === 'laboratory' ? `<button class="secondary-button" data-label-print="specimen|${h(id)}">${h(t('Preview specimen label'))}</button>` : `<button class="secondary-button" data-label-print="order|${h(kind)}|${h(id)}">${h(t('Print order label'))}</button>`}${again}${native ? `<button class="secondary-button" ${native}>${h(t('Open'))}</button>` : ''}`, t(orderKindLabels[kind]));
}
export function commentThread(kind, id, patientId = state().patientId) {
  const comments = state().orderComments.find(entry => entry.patientId === patientId && entry.id === `${kind}:${id}`)?.comments || [];
  return `<section class="order-comments"><div class="eyebrow">${h(t('Comments by placer and filler'))}</div>${comments.map(item => `<p class="small"><strong>${h(item.by)}</strong> · ${app.stamp(item.at)}<br>${h(item.text)}</p>`).join('')}<form id="order-comment-form" class="order-inline-action" data-kind="${h(kind)}" data-id="${h(id)}" data-patient="${h(patientId)}"><label class="field grow"><input id="order-comment" autocomplete="off" aria-label="${h(t('Add a comment'))}" maxlength="1000" required/></label><button type="submit" class="text-button">${app.icon('plus')}${h(t('Add comment'))}</button></form>${errorBox('order-comment-error')}</section>`;
}

const attachedGuide = id => (state().orderGuides || []).find(item => item.id === id && item.patientId === state().patientId && !item.removedAt);
// A version conflict may have reloaded the workspace while the guide was open.
// Refresh only the guides on return, keeping the order's other edits intact.
function guideBack(kind, id) {
  const section = app.dialog.querySelector('[data-order-guide]')?.closest('section');
  const guides = state().orderGuides;
  section?.closest('.dialog-body').addEventListener('dialogrestore', () => {
    if (guides !== state().orderGuides) section.outerHTML = orderGuides(kind, id);
  }, { once: true });
  return cancel();
}
export function orderGuides(kind, id) {
  const guides = (state().orderGuides || []).filter(item => item.patientId === state().patientId && item.kind === kind && item.orderId === id && !item.removedAt);
  return `<section class="stack"><h3>${h(t('Preparation guides'))}</h3>${guides.map(item => `<article class="reversal-preview" data-order-guide-id="${h(item.id)}"><strong>${r(item.guideLabel)}</strong><p class="order-guide-text">${h(item.instructions)}</p><p class="small muted">${h(item.to || '')} · ${app.stamp(item.updatedAt || item.at)} · ${r(item.status)}</p>${canOrderServices(user()) ? `<div class="row"><button type="button" class="text-button" data-order-guide-edit="${h(item.id)}">${app.icon('edit')}${h(t('Edit guide'))}</button><button type="button" class="text-button" data-order-guide-remove="${h(item.id)}">${h(t('Remove guide'))}</button></div>` : ''}</article>`).join('')}${canOrderServices(user()) ? `<button class="secondary-button" data-order-guide="${h(kind)}|${h(id)}">${h(t('Attach preparation guide'))}</button>` : ''}</section>`;
}
function guideTemplateText(template) {
  return listOf(template.text).map(part => fillTemplate(recordText(part), { ...stayPlaceholders(record(), getLanguage()), patient: record().patient.name, code: record().patient.personalCode })).join('\n');
}
function showOrderGuide(kind, id, guideId = null) {
  if (!canOrderServices(user())) return;
  const templates = config().forms.filter(item => item.signer === 'Not signed'), guide = guideId ? attachedGuide(guideId) : null;
  if (guideId && (!guide || guide.kind !== kind || guide.orderId !== id)) return;
  if (!guide && !templates.length) return app.openDialog('Attach preparation guide', `${app.patientIdentity()}<p class="empty">${h(t('No unsigned information sheets are available.'))}</p>`, guideBack(kind, id), 'Preparation guides');
  const text = guide ? guide.instructions : guideTemplateText(templates[0]);
  app.openDialog(guide ? 'Edit preparation guide' : 'Attach preparation guide', `<form id="order-guide-form" class="stack" data-kind="${h(kind)}" data-id="${h(id)}"${guide ? ` data-guide="${h(guide.id)}" data-version="${guide.version}"` : ''}>${app.patientIdentity()}${guide ? `<strong>${r(guide.guideLabel)}</strong>` : field('Information sheet or leaflet', searchableSelect('order-guide-template', 'Information sheet or leaflet', templates.map(item => [item.id, r(item.label)])))}${field('Text for this patient (editable)', `<textarea id="order-guide-text" aria-label="${h(t('Text for this patient (editable)'))}" rows="9" maxlength="4000" required>${h(text)}</textarea>`)}<p class="small muted">${h(t('The guide is saved with this order and queued locally. No e-mail is sent in the demo.'))}</p>${errorBox()}</form>`, `${guideBack(kind, id)}<button type="submit" form="order-guide-form" class="primary-button">${h(t('Save guide'))}</button>`, 'Preparation guides');
}
function showRemoveGuide(id) {
  const guide = attachedGuide(id);
  if (!guide || !canOrderServices(user())) return;
  app.openDialog('Remove preparation guide?', `${app.patientIdentity()}<strong>${r(guide.guideLabel)}</strong><p class="order-guide-text">${h(guide.instructions)}</p>${errorBox()}`, `${guideBack(guide.kind, guide.orderId)}<button type="button" class="primary-button" data-order-guide-remove-confirm="${h(guide.id)}" data-order-guide-version="${guide.version}">${h(t('Remove guide'))}</button>`, 'Preparation guides');
}

// ---- New order ----
// Each enabled score is also orderable by name (it opens the score form).
const scoreEntries = () => enabledScores(state().patientCase?.scores).map(score => ({ id: `score:${score.id}`, type: 'score', specialty: 'Scores', group: 'Scores', label: score.label, code: score.short, open: { scoreId: score.id }, instructions: '', terms: [score.short, score.group] }));
const catalogue = () => [...orderCatalogue(config(), state().orIcu?.config?.services || []), ...scoreEntries()]
  .filter(entry => entry.open.specialtyKind ? canWriteSpecialty(entry.open.specialtyKind, user()) : entry.open.task ? !isCareAssistant(user()) : entry.id === 'nursing:diet' ? canWriteSpecialty('dietOrder', user()) : entry.id !== 'nursing:device-removal' || canNurse(user()) && !isCareAssistant(user()));
const sections = {
  all: ['Quick access', 'list'],
  laboratory: ['Laboratory', 'lab'],
  radiology: ['Radiology', 'imaging'],
  endoscopy: ['Endoscopy', 'monitor'],
  consultations: ['Consultations', 'people'],
  services: ['Studies and services', 'care'],
  surgery: ['Operations', 'scalpel'],
  sets: ['Order sets', 'clipboard'],
  previous: ['Previous orders', 'clock'],
};
const sectionName = id => t(sections[id][0]);
const specialtyRequest = entry => entry.open.target?.startsWith('specialty:');
const orderLabel = entry => specialtyRequest(entry) ? entry.specialty : entry.label;
const byLabel = (a, b) => recordText(orderLabel(a)).localeCompare(recordText(orderLabel(b)), getLanguage());
const resultPages = new WeakMap();
const catalogueEntry = id => resultPages.get(app.dialog.querySelector('#catalogue-results'))?.get(id) || catalogue().find(entry => entry.id === id);

function orderOption(entry, context = '') {
  const id = h(entry.id), steps = listOf(entry.instructions);
  const external = entry.type === 'laboratory' && labRouteFor(entry.open.testIds?.[0] || '') === 'external';
  const info = entry.children || steps.length ? `<details>
    <summary>${entry.children ? h(t('{count} tests', { count: entry.children.length })) : h(t('Instructions'))}${icon('chevronDown')}</summary>
    <div>${entry.children ? `<p>${entry.children.map(r).join(', ')}</p>` : ''}
      ${steps.length ? `<ul>${steps.map(step => `<li>${r(step)}</li>`).join('')}</ul>
        <div class="row wrap"><button class="text-button" data-instructions-print="${id}">${h(t('Print instructions'))}</button>
        <button class="text-button" data-instructions-send="${id}">${h(t('E-mail to patient (demo)'))}</button></div>` : ''}
    </div></details>` : '';
  return `<div class="catalogue-choice">
    <button data-catalogue-item="${id}"><span>${r(orderLabel(entry))}${entry.regionLabel ? ' · ' + r(entry.regionLabel) : ''}${entry.code ? ` <small>${r(entry.code)}</small>` : ''}
      ${external ? `<span class="lab-route-label" data-lab-route="external">${h(t('External'))}</span>` : ''}</span>
      ${context ? `<small>${h(context)}</small>` : ''}</button>${info}</div>`;
}

function orderGroup(title, content, compact = false) {
  return content ? `<section class="order-group"><h3>${r(title)}</h3><div class="catalogue-grid${compact ? ' compact' : ''}">${content}</div></section>` : '';
}

function browseOrders(section, entries, favourites) {
  const options = items => items.map(item => orderOption(item)).join('');
  const specialties = entries.filter(specialtyRequest).sort(byLabel);
  if (section === 'all') {
    const pick = ids => options(ids.map(id => entries.find(entry => entry.id === id)).filter(Boolean));
    return orderGroup('Favourites', favourites, true)
      + orderGroup('Laboratory', pick(['lab:panel:fbc', 'lab:panel:renal', 'lab:panel:liver', 'lab:panel:coag']))
      + orderGroup('Endoscopy', options(entries.filter(item => orderSection(item) === 'endoscopy')))
      + orderGroup('Interventional radiology', options(entries.filter(item => item.type === 'imaging' && item.procedure)))
      + orderGroup('Consultations', options(specialties), true);
  }
  // SIM16 4d1: the MDT meeting and the pharmacist review lead, ahead of the long specialty list.
  if (section === 'consultations') return orderGroup('Other consultations', options(entries.filter(item => !specialtyRequest(item))))
    + orderGroup('Specialty', options(specialties), true);
  return '';
}

const labPickers = new WeakMap();
export function showNewOrder(labCommand = null) {
  const labOnly = !canOrderServices(user());
  if (labOnly && (!labCommand || !allows(user(), 'orderLab'))) return;
  const active = labPickers.get(app.dialog.querySelector('.order-lab'));
  if (active && labCommand && !labCommand.reuse) return active(labCommand);
  const nav = labOnly ? '' : Object.entries(sections).map(([id, [label, symbol]]) =>
    `<button data-order-section="${id}" aria-pressed="${id === 'all'}">${icon(symbol)}<span>${h(t(label))}</span></button>`).join('');
  app.openDialog('New order', `<div class="order-picker${labOnly ? ' lab-only' : ''}">
    <div class="order-find">${icon('search')}<input type="search" id="catalogue-search" class="order-search" maxlength="160" aria-label="${h(t('Search the order catalogue'))}" placeholder="${h(t('Search by name, specialty or code'))}" autocomplete="off"/></div>
    <nav aria-label="${h(t('New order'))}">${nav}</nav>
    <div id="catalogue-results" class="catalogue-results"></div>
    <div class="order-lab" hidden></div>
  </div>${errorBox()}`);
  const dialog = app.dialog, search = dialog.querySelector('#catalogue-search'), results = dialog.querySelector('#catalogue-results');
  const patient = record().patient;
  dialog.querySelector('#dialog-title').insertAdjacentHTML('afterend', `<span class="order-for" data-submission-patient="${h(patient.id)}"><strong>${h(patient.name)}</strong><span class="order-patient-separator"> · </span>${app.ageSexCode(patient)}</span>
    ${!labOnly && user()?.admin ? `<button class="icon-button" data-orders="settings" title="${h(t('Order catalogue settings'))}" aria-label="${h(t('Order catalogue settings'))}">${icon('settings')}</button>` : ''}`);
  // The browser caches individual national choices for forms. Browse the complete
  // national lists from the server so cached choices never jump ahead of a page.
  let entries, previous;
  const lab = dialog.querySelector('.order-lab'), navBar = dialog.querySelector('.order-picker nav');
  let section = 'all';
  function render() {
    entries ??= catalogue().filter(entry => !/^(surgery|service|imaging):(tk|tehik|ncsp)-/.test(entry.id) &&
      (sample || !config().nationalStudies || entry.procedure || entry.id === 'surgery:cvc' || !['imaging', 'service', 'surgery'].includes(entry.type)));
    if (section === 'previous') previous ??= patientOrders(state().patientId, orderData()).filter(item => ['laboratory', 'imaging'].includes(item.kind));
    navBar.querySelector('[data-order-section="all"] span').textContent = search.value.trim() ? t('All results') : t('Quick access');
    renderCatalogue(results, entries, previous, section, search.value.trim());
  }
  function selectSection(id, command) {
    const laboratory = id === 'laboratory';
    if (laboratory && !lab.childElementCount) {
      if (!app.showLabOrder(command || {}, null, lab)) return;
      if (command?.panelId || command?.testIds?.length) markChanged();
      if (!command && search.value.trim()) {
        const input = dialog.querySelector('#order-search');
        input.value = search.value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    } else if (laboratory && command) {
      app.addLabTests(command);
      markChanged();
    }
    section = id;
    for (const button of navBar.children) button.setAttribute('aria-pressed', String(button.dataset.orderSection === section));
    const labSearch = dialog.querySelector('#order-search');
    if (labSearch) labSearch.hidden = !laboratory;
    search.hidden = laboratory;
    lab.hidden = !laboratory;
    results.hidden = laboratory;
    if (!laboratory) render();
    if (command) labSearch.focus();
  }
  // Switching sections keeps the actual controls mounted, including pending
  // specimen answers, urgency, open groups and the lab catalogue's own query.
  labPickers.set(lab, command => selectSection('laboratory', command));
  navBar.addEventListener('click', event => {
    const button = event.target.closest('[data-order-section]');
    if (button && section !== button.dataset.orderSection) selectSection(button.dataset.orderSection);
  });
  const markChanged = () => { lab.dataset.changed = 'true'; };
  lab.addEventListener('change', event => {
    if (!event.target.matches('#order-group, #order-lab-route')) markChanged();
  });
  lab.addEventListener('input', event => {
    if (event.target.matches('textarea, input:not([type=checkbox])')) markChanged();
  });
  lab.addEventListener('click', event => {
    if (event.target.closest('[data-add-tests], [data-remove-test]')) markChanged();
  });
  const protectLab = event => {
    if (!lab.dataset.changed) return;
    const action = event.target.closest('[data-catalogue-item], [data-pc-task-score], [data-order-saved], [data-order-set], [data-order-again], [data-orders="settings"], [data-instructions-print]');
    // SIM14 2O4: the blood products form inside the lab order returns to it after ordering.
    if (!action || action.dataset.catalogueItem?.startsWith('lab:') || action.matches('.lab-blood-order')) return;
    if (!window.confirm(t('Open another form? You can go back to your lab order before saving or closing.'))) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  dialog.querySelector('.order-picker').addEventListener('click', protectLab, true);
  dialog.querySelector('[data-orders="settings"]')?.addEventListener('click', protectLab);
  search.addEventListener('input', render);
  search.addEventListener('keydown', event => {
    if (event.isComposing || !['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
    const items = [...results.querySelectorAll('.catalogue-choice > button')].filter(item => item.getClientRects().length);
    const current = results.querySelector('.order-highlight');
    if (!items.length) return;
    event.preventDefault();
    if (event.key === 'Enter') {
      if (current || search.value.trim()) (current || items[0]).click();
      return;
    }
    const index = Math.max(0, Math.min(items.length - 1, items.indexOf(current) + (event.key === 'ArrowDown' ? 1 : -1)));
    current?.classList.remove('order-highlight');
    items[index].classList.add('order-highlight');
    items[index].scrollIntoView({ block: 'nearest' });
  });
  if (labCommand) selectSection('laboratory', labCommand);
  else { render(); search.focus(); }
}

// Local and registered entries share one tree. Fetch the next page only for
// groups that are expanded and close to the visible portion of the list.
function loadVisibleOrders(results) {
  const bounds = results.getBoundingClientRect();
  for (const button of results.querySelectorAll('[data-next-order-page]')) {
    const row = button.getBoundingClientRect();
    if (row.height && row.top < bounds.bottom + 96 && row.bottom > bounds.top) button.click();
  }
}

function pageOrders(results, container, params, option, empty = '') {
  const choices = resultPages.get(results);
  const status = document.createElement('div');
  status.className = 'small muted order-more';
  status.setAttribute('role', 'status');
  container.append(status);
  status.textContent = t('Loading…');
  queueSearchPages(container, { kind: 'orders', language: getLanguage(), ...params }, (rows, next) => {
    const items = rows.filter(item => !choices.has(item.id));
    for (const item of items) choices.set(item.id, item);
    status.insertAdjacentHTML('beforebegin', items.map(option).join(''));
    status.textContent = !choices.size && !next ? empty : '';
    if (!next) return;
    status.innerHTML = `<button class="text-button" data-next-order-page>${h(t('More results'))}</button>`;
    status.firstChild.onclick = () => { status.textContent = t('Loading…'); next(); };
    requestAnimationFrame(() => loadVisibleOrders(results));
  }, () => { status.textContent = t('Could not load the reference data.'); }, params.query ? 140 : 0);
}

const siteOrder = ['Head and neck', 'Chest', 'Abdomen and pelvis', 'Pelvis', 'Spine', 'Upper limb', 'Lower limb', 'Extremity', 'Blood vessels', 'Multiple regions', 'Other regions'];
// The small demo catalogue uses one order form per modality, with a region
// selector. Its site shortcuts preselect that field on the same form.
function imagingSiteChoices(entries, choices) {
  return entries.flatMap(entry => {
    if (!['imaging-xr', 'imaging-us', 'imaging-ct', 'imaging-mr'].includes(entry.open.studyId)) return [entry];
    return imagingRegions.map(region => {
      const site = ({ head: 'Head and neck', abdomen: 'Abdomen and pelvis', cap: 'Multiple regions', hip: 'Lower limb' })[region.id] || region.label;
      const item = { ...entry, id: entry.id + ':' + region.id, site, regionLabel: region.label, open: { ...entry.open, region: region.id } };
      choices.set(item.id, item);
      return item;
    });
  });
}

function orderBranchContents(items, sites) {
  const grid = rows => `<div class="catalogue-grid">${rows.map(item => orderOption(item)).join('')}</div>`;
  if (!sites?.length && !items.some(item => item.site)) return grid(items);
  const local = Map.groupBy(items, item => item.site || 'Other regions');
  const counts = new Map((sites || []).map(({ site, count }) => [site, count]));
  const labels = [...new Set([...local.keys(), ...counts.keys()])].sort((a, b) => siteOrder.indexOf(a) - siteOrder.indexOf(b));
  return `<div class="order-sites">${labels.map(site => {
    const rows = local.get(site) || [], count = counts.get(site) || 0;
    if (!count && rows.length === 1) return grid(rows);
    return `<details class="order-category" data-order-site="${h(site)}"><summary>${r(site)} (${rows.length + count})</summary>${grid(rows)}</details>`;
  }).join('')}</div>`;
}

function browseOrderGroups(results, section, entries) {
  if (section === 'radiology') entries = imagingSiteChoices(entries, resultPages.get(results));
  const local = Map.groupBy(entries, orderBrowseGroup);
  const show = (groups, failed = false) => {
    const remote = new Map(groups.map(group => [group.label, group]));
    const names = [...new Set([...local.keys(), ...remote.keys()])];
    const modalities = ['Interventional radiology', ...imagingModalities.map(item => item.label)];
    if (section === 'endoscopy') {
      const order = ['Gastrointestinal endoscopy', 'Airway endoscopy', 'Gynaecological endoscopy', 'Other endoscopic procedures'];
      names.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    } else if (section === 'radiology') names.sort((a, b) => modalities.indexOf(a) - modalities.indexOf(b));
    else names.sort((a, b) => recordText(a).localeCompare(recordText(b), getLanguage()));
    results.innerHTML = `<div class="order-tree">${names.map(label => {
      const items = local.get(label) || [];
      return `<details class="order-category" data-order-branch="${h(label)}" ${['Interventional radiology', 'Gastrointestinal endoscopy'].includes(label) || names.length === 1 ? 'open' : ''}>
        <summary>${r(label)} (${items.length + (remote.get(label)?.count || 0)})</summary>
        ${orderBranchContents(items, remote.get(label)?.sites)}
      </details>`;
    }).join('')}</div>${failed ? `<p class="small muted">${h(t('Could not load the reference data.'))}</p>` : !names.length ? h(t('Nothing in the catalogue matches your search.')) : ''}`;
    for (const branch of results.querySelectorAll('[data-order-branch], [data-order-site]')) {
      const group = branch.closest('[data-order-branch]').dataset.orderBranch, site = branch.dataset.orderSite;
      const source = remote.get(group);
      let pending = site ? source?.sites.some(item => item.site === site) : source && !source.sites?.length;
      const expand = () => {
        if (!branch.open) return;
        if (pending) {
          pending = false;
          pageOrders(results, branch.lastElementChild, { filter: section, group, site }, item => orderOption(item));
        }
        loadVisibleOrders(results);
      };
      branch.addEventListener('toggle', expand);
      expand();
    }
  };
  if (!config().nationalStudies && section !== 'surgery') return show([]);
  results.textContent = t('Loading…');
  queueSearch(results, { kind: 'order-groups', filter: section }, ({ groups }) => show(groups), () => show([], true), 0);
}

function renderCatalogue(results, entries, previous, section, query) {
  cancelSearch(results);
  results.scrollTop = 0;
  results.onscroll = () => loadVisibleOrders(results);
  const all = section === 'all';
  const found = searchCatalogue(entries.filter(item => all || orderSection(item) === section), query, recordText);
  resultPages.set(results, new Map(found.map(item => [item.id, item])));
  if (!query && ['radiology', 'endoscopy', 'services', 'surgery'].includes(section)) return browseOrderGroups(results, section, found);
  const matches = (label, specialty, children) => searchCatalogue([{ label, specialty, group: '', children }], query, recordText).length;
  const favourites = all ? (user().labFavorites || []).filter(item => matches(item.name, 'Favourites')).map(item =>
    `<div class="catalogue-choice"><button data-order-saved="${h(item.id)}">${h(item.name)}</button></div>`).join('') : '';
  const sets = section === 'sets' || (all && query) ? config().sets.filter(set => matches(set.label, 'Order sets', listOf(set.items))).map(set =>
    `<div class="catalogue-choice"><button data-order-set="${h(set.id)}"><span>${r(set.label)}<small>${listOf(set.items).map(r).join(', ')}${set.bedNights ? ' · ' + h(t('{nights} bed nights in {ward}', { nights: set.bedNights, ward: recordText(set.ward) })) : ''}</small></span></button></div>`).join('') : '';
  const prior = section === 'previous' ? previous.filter(item => matches(item.label, orderKindLabels[item.kind])).map(item =>
    `<div class="catalogue-choice"><button data-order-again="${h(item.kind)}|${h(item.id)}"><span>${r(item.label)}<small>${item.time ? app.stamp(item.time) : ''} · ${h(item.requester || item.id)}</small></span>${statusBadge(item.status)}</button></div>`).join('') : '';
  const option = item => orderOption(item, all ? sectionName(orderSection(item)) : '');
  const assessments = all && query.trim().length >= 2 ? app.assignableScores(query).map(score =>
    `<div class="catalogue-choice"><button type="button" data-pc-task-new data-pc-task-score="${h(score.id)}"><span>${r(score.short)}<small>${r(score.label)}</small></span><small>${h(t('Assign assessment'))}</small></button></div>`).join('') : '';
  const content = (query ? orderGroup('Favourites', favourites, true) + orderGroup(all ? 'All results' : sections[section][0], found.map(option).join('')) + orderGroup('Scores and scales', assessments)
    : browseOrders(section, found, favourites)) + orderGroup('Order sets', sets) + orderGroup('Previous orders', prior);
  // SIM13 4W2: a medicine, tube feed or oxygen found here opens its prescription directly.
  const drugs = all && query.length >= 3 && allows(user(), 'prescribe') ? searchFormulary(query, undefined, drug => [drug.name, recordText(drug.name)]).slice(0, 3) : [];
  const hint = drugs.length
    ? `<p class="small muted">${h(t('Medicines are prescribed in the Medications tab: New prescription.'))}</p><div class="row wrap">${drugs.map(({ drug }) => `<button type="button" class="text-button" data-order-prescribe="${h(drug.id)}">${icon('plus')}${h(t('Prescribe {medicine}', { medicine: recordText(drug.name) }))}</button>`).join('')}</div>` : '';
  const paged = !['sets', 'previous'].includes(section) && (!all || query) && (config().nationalStudies || all || section === 'surgery');
  const empty = section === 'previous' && !query ? t('No previous laboratory or radiology orders.') : t('Nothing in the catalogue matches your search.');
  results.innerHTML = content + hint;
  if (!paged) {
    if (!content) results.textContent = empty;
    return;
  }
  const grid = document.createElement('div');
  grid.className = 'catalogue-grid';
  results.append(grid);
  pageOrders(results, grid, { query, filter: all ? '' : section }, option, content ? '' : empty);
}

// Opens the composer of an entry's order type, prefilled with the entry.
function trigger(attributes) {
  const button = document.createElement('button');
  for (const [name, content] of Object.entries(attributes)) button.setAttribute(name, content);
  button.hidden = true;
  app.dialog.querySelector('.dialog-body').append(button);
  button.click();
  button.remove();
}
const setValue = (selector, content) => {
  const element = app.dialog.querySelector(selector);
  const known = selector === '#img-study' ? imagingChoices(config()).some(study => study.id === content) : [...(element?.options || [])].some(option => option.value === content);
  if (element && known) { element.value = content; element.dispatchEvent(new Event('change', { bubbles: true })); }
};
export function openCatalogueOrder(id) {
  const entry = catalogueEntry(id);
  if (entry?.detail) rememberChoice(entry.type, entry.detail);
  if (!entry) return;
  if (entry.type === 'laboratory') return app.showOrder({ ...entry.open, timing: 'now', priority: 'routine' });
  if (entry.type === 'imaging') { showImagingComposer(entry.open.studyId); if (entry.open.exam) setValue('#img-exam', entry.open.exam); if (entry.open.region) setValue('#img-region', entry.open.region); return; }
  if (entry.type === 'consultation') { trigger({ 'data-action': 'new-referral' }); return setValue('#referral-target', entry.open.target === 'external' ? app.dialog.querySelector('#referral-target option[value^="external:"]')?.value : entry.open.target); }
  if (entry.type === 'surgery') { trigger({ 'data-or-request': '' }); setValue('#or-patient', state().patientId);
    if (entry.open.serviceId.startsWith('ncsp-')) app.dialog.querySelector('#or-service').add(new Option(entry.code + ' · ' + entry.label, entry.open.serviceId));
    return setValue('#or-service', entry.open.serviceId); }
  if (entry.type === 'consilium') return showConsiliumForm();
  if (entry.type === 'pharmacist-review') return trigger({ 'data-mc': 'request-pharmacist-review' });
  if (entry.type === 'appointment') return trigger({ 'data-spc-dialysis-series': '' });
  if (entry.type === 'blood') return trigger({ 'data-mc': entry.id === 'blood:mtp' ? 'mtp' : 'blood-order' });
  if (entry.id === 'nursing:diet') return trigger({ 'data-spc-new': 'dietOrder' });
  if (entry.open.specialtyKind) return trigger({ 'data-spc-new': entry.open.specialtyKind });
  if (entry.open.task) return trigger({ 'data-pc-task-new': '', 'data-pc-task-patient': state().patientId });
  if (entry.type === 'score') return trigger({ 'data-pc-score': entry.open.scoreId });
  if (entry.id === 'nursing:device-removal') return showDeviceRemoval();
  // The patient is named so a nursing view of another patient does not take the order.
  if (entry.type === 'nursing') return trigger({ 'data-nu-problem': entry.open.diagnosisId, 'data-nu-patient': state().patientId });
  showServiceForm(entry.open.serviceId);
}
// SIM17 ORD-DEVRM: lists the chart patient's devices in place; "Plan removal" is handled by the nursing view.
function showDeviceRemoval() {
  const devices = (state().nursing?.entries || []).filter(item => item.patientId === state().patientId && item.kind === 'device' && !item.removedAt);
  const planned = id => state().tasks?.some(task => task.status === 'open' && task.source?.deviceId === id);
  const rows = devices.map(device => `<li class="row spread"><span><strong>${h(t(deviceType(device.typeId)?.label || device.typeId))}</strong> · ${h(demoDevice(device) ? recordText(device.site) : device.site)}</span>${planned(device.id) ? `<span class="badge neutral">${h(t('Planned'))}</span>` : `<button type="button" class="secondary-button" data-nu-plan-removal="${h(device.id)}">${h(t('Plan removal'))}</button>`}</li>`).join('');
  app.openDialog('Remove a line, drain or catheter', `${app.patientIdentity()}${rows ? `<ul class="stack">${rows}</ul>` : `<p class="empty">${h(t('No devices in place.'))}</p>`}`, cancel('Close'), 'Nursing care');
}
function printInstructions(id) {
  const entry = catalogueEntry(id);
  app.openDialog(entry.label, `${app.patientIdentity()}<div class="print-only"><span>${h(t('Order instructions'))}</span><span>${app.stamp(getDemoNow())}</span></div><ul>${listOf(entry.instructions).map(step => `<li>${r(step)}</li>`).join('')}</ul>`, `<button class="primary-button" data-print-dialog>${h(t('Print'))}</button>`, 'Order instructions');
}

// ---- Service orders ----
function serviceRepetitionFields(service) {
  const options = [
    ['', h(t('Once'))],
    ...monitoringHours(service.id).map(hours => [hours, h(hours === 1 ? t('Every hour') : t('Every {hours} hours', { hours }))]),
    [24, h(t('Every day'))], [48, h(t('Every other day'))], [72, h(t('Every 3 days'))],
    [168, h(t('Weekly'))], ['weekdays', h(t('On selected days'))],
  ];
  const counts = Array.from({ length: 9 }, (_, index) => [index + 2, index + 2]);
  const days = [1, 2, 3, 4, 5, 6, 7].map(day => `<label class="check-row"><input type="checkbox" name="service-weekday" value="${day}"/>${h(app.date(addDays('2026-11-30', day - 1) + 'T12:00:00Z', { day: undefined, month: undefined, weekday: 'short' }))}</label>`);
  return `<div class="field-grid">
    ${field('Repetition', select('service-every', 'Repetition', options, ''))}
    ${field('Total orders', select('service-count', 'Total orders', counts, 2))}
  </div><fieldset id="service-weekdays" class="study-boolean-field">
    <legend>${h(t('Days for subsequent orders'))}</legend>
    <div class="study-boolean-choices">${days.join('')}</div>
    ${errorBox('service-weekday-error')}
  </fieldset>`;
}
function syncServiceRepetition() {
  const schedule = value('service-every');
  const count = app.dialog.querySelector('#service-count');
  count.closest('.field').hidden = count.disabled = !schedule;
  const days = app.dialog.querySelector('#service-weekdays');
  days.hidden = days.disabled = schedule !== 'weekdays';
}
function showServiceForm(serviceId, day) {
  const current = record(), services = serviceChoices(config()).filter(item => canOrderService(user(), item) &&
    (sample || !config().nationalStudies || item.id.startsWith('tk-') || isProcedureStudy(item) || item.id === serviceId));
  const service = services.find(item => item.id === serviceId) || services[0];
  app.openDialog('New service order', `<form id="service-form" class="stack">${app.patientIdentity()}<div class="field-grid">${field('Service', searchableSelect('service-id', 'Service', services.map(item => [item.id, `${r(item.label)} · ${r(item.specialty)}`]), service.id, config().nationalStudies ? 'data-reference="service"' : ''))}${encounterSelect('service-encounter', current)}${field('Priority', select('service-priority', 'Priority', servicePriorities.map(item => [item, r(item)]), 'Routine'))}</div><div id="service-scheduling"></div><div id="service-repetition" class="stack" hidden></div><div id="service-fields" class="field-grid"></div>${field('Note', `<textarea data-rich-text id="service-note" aria-label="${h(t('Note'))}" maxlength="1000" rows="2"></textarea>`)}<div id="service-instructions"></div>${errorBox()}</form>`, footer('service-form', 'Place order'), 'Service order');
  syncServiceForm(true, day);
}
function syncServiceForm(changedStudy = false, day = changedStudy ? undefined : value('service-day') || undefined) {
  const service = serviceChoices(config()).find(item => item.id === value('service-id'));
  const study = studiesOf(config()).find(item => item.id === service.id);
  const answers = changedStudy ? {} : readPrerequisites(app.dialog, study, config(), 'service');
  if (changedStudy) {
    const repetition = app.dialog.querySelector('#service-repetition');
    repetition.hidden = isProcedureStudy(service);
    repetition.innerHTML = repetition.hidden ? '' : serviceRepetitionFields(service);
    if (!repetition.hidden) syncServiceRepetition();
  }
  // An urgent service is done as soon as possible, like urgent imaging: no slot is booked.
  const asap = value('service-priority') === 'Urgent' && !monitoringKind(service.id);
  app.dialog.querySelector('#service-scheduling').innerHTML = monitoringKind(service.id) ? app.timeField('service-monitor-at', 'Planned time', getDemoNow()) : asap ? `<p class="small muted">${h(t('Urgent orders are not booked into a slot: leave the time empty for as soon as possible, or enter the agreed time.'))}</p>${app.timeField('service-urgent-at', 'Agreed time (optional)', null)}` : studyTimeFields(study, bookOf(state()), { prefix: 'service', day });
  app.dialog.querySelector('#service-fields').innerHTML = prerequisiteFields(study, config(), answers, 'service', record());
  const steps = listOf(service.instructions);
  // Outpatient haemodialysis runs on the dialysis stations' calendar; the series is booked there.
  const dialysis = /dialys/i.test(service.label) ? `<p class="small muted">${h(t('Outpatient haemodialysis sessions are booked on a dialysis station.'))} <button type="button" class="text-button" data-spc-dialysis-series>${h(t('Book a dialysis series'))}</button></p>` : '';
  app.dialog.querySelector('#service-instructions').innerHTML = (steps.length ? `<div class="reversal-preview"><div class="eyebrow">${h(t('Instructions'))}</div><ul class="small">${steps.map(step => `<li>${r(step)}</li>`).join('')}</ul></div>` : '') + dialysis;
}
function saveServiceForm() {
  const service = serviceChoices(config()).find(item => item.id === value('service-id'));
  const schedule = value('service-every'), count = Number(value('service-count'));
  let repeat;
  if (schedule === 'weekdays') {
    const weekdays = [...app.dialog.querySelectorAll('[name="service-weekday"]:checked')].map(box => Number(box.value));
    if (!weekdays.length) return showError('Choose at least one weekday.', 'service-weekday-error');
    repeat = { count, weekdays };
  } else if (schedule) repeat = { count, everyHours: Number(schedule) };
  const study = studiesOf(config()).find(item => item.id === service.id);
  app.saveChange('service-orders', { patientId: state().patientId, encounterId: value('service-encounter'), serviceId: service.id, priority: value('service-priority'), plannedAt: monitoringKind(service.id) ? app.readInputTime('#service-monitor-at') : app.dialog.querySelector('#service-urgent-at') ? app.readInputTime('#service-urgent-at') || null : readStudyTime(app.dialog, 'service'), note: value('service-note') || null, fields: readPrerequisites(app.dialog, study, config(), 'service'), repeat }, 'Service order placed.', { errorId: 'dialog-error' });
}
// Laboratory and radiology reject only with a catalogue reason (the API checks it too).
const reasonSelect = id => field('Reason if cancelled', `<span class="select-wrap"><select data-searchable id="${id}" aria-label="${h(t('Reason if cancelled'))}"><option value="">${h(t('Choose…'))}</option>${config().reasons.map(item => `<option value="${h(item.label)}">${r(item.label)}</option>`).join('')}</select></span>`);
const reasonInput = (id, label) => `${field(label, `<input id="${id}" data-suggestions="${id}-list" aria-label="${h(t(label))}" maxlength="500"/>`)}<datalist id="${id}-list">${config().reasons.map(item => `<option value="${h(recordText(item.label))}"></option>`).join('')}</datalist>`;
// SIM12 4X2: the structured procedure protocol, for service procedures (gastroscopy) and interventional imaging (port removal).
// The start is the time performed; a specimen named here is sent for histology as a linked order.
export const protocolFields = () => `<fieldset class="stack"><legend>${h(t('Procedure protocol'))}</legend><div class="field-grid">${app.timeField('protocol-end', 'End time (optional)', '')}${field('Operator', `<input id="protocol-operator" maxlength="120" value="${h(user()?.name || '')}" aria-label="${h(t('Operator'))}"/>`)}${field('Anaesthesia or sedation', select('protocol-sedation', 'Anaesthesia or sedation', sedationLevels.map(item => [item, h(t(item))]), 'None'))}</div><div class="field-grid">${field('Specimen sent for histology (optional)', `<input id="protocol-specimen" maxlength="120" aria-label="${h(t('Specimen sent for histology (optional)'))}"/>`)}${field('Device inserted or removed (optional)', `<input id="protocol-device" maxlength="120" aria-label="${h(t('Device inserted or removed (optional)'))}"/>`)}</div></fieldset>`;
export const readProtocol = () => { const endAt = app.readInputTime('#protocol-end'); return { ...(endAt ? { endAt } : {}), operator: value('protocol-operator'), sedation: value('protocol-sedation'), ...(value('protocol-specimen') ? { specimen: value('protocol-specimen') } : {}), ...(value('protocol-device') ? { device: value('protocol-device') } : {}) }; };
// The protocol as detail rows; the specimen links to its histology order and shows the result status.
export const protocolRows = (protocol, patientId) => {
  if (!protocol) return [];
  const histology = protocol.specimenOrderId && state().labResults?.find(item => item.orderId === protocol.specimenOrderId && item.patientId === patientId);
  return [['Procedure protocol', `${protocol.endAt ? `${h(t('Ended'))} ${app.stamp(protocol.endAt)} · ` : ''}${h(t('Operator'))}: ${h(protocol.operator)} · ${h(t(protocol.sedation))}`],
    ...(protocol.specimen ? [['Specimen sent for histology', `${h(protocol.specimen)}${protocol.specimenOrderId ? ` · <button class="text-button" data-order-detail="laboratory|${h(protocol.specimenOrderId)}" data-order-patient="${h(patientId)}">${h(t(histology && ['Released', 'Amended'].includes(histology.status) ? 'Histology result' : 'Histology order'))}</button>` : ''}`]] : []),
    ...(protocol.device ? [['Device inserted or removed', h(protocol.device)]] : [])];
};
function showServiceOrder(id) {
  const order = state().serviceOrders.find(item => item.id === id);
  if (!order) return;
  state().patientId = order.patientId;
  const service = serviceChoices(config()).find(item => item.id === order.serviceId) || { filler: order.filler };
  const me = user(), open = !closedServiceStatuses.includes(order.status), filler = open && fillsService(me, service) && state().role === 'clinician', approver = open && approversOf(service, order).includes(me?.id), requester = open && order.requesterId === me?.id;
  const rows = [['Service', `${r(order.label)} · ${r(order.specialty)}`], ['Status', statusBadge(order.status)], ...(order.doneAt ? [['Time performed', `${app.stamp(order.doneAt)}${order.room ? ` · ${h(order.room)}` : ''}`]] : []), ['Planned time', order.asap ? `${h(t('As soon as possible'))} · ${app.stamp(order.plannedAt)}` : order.plannedAt ? app.stamp(order.plannedAt) : h(t('Without a time'))], ['Priority', r(order.priority)], ['Performed by', r(order.filler)], ['Ordered by', `${h(order.requester)} · ${app.stamp(order.createdAt)}`], ...(order.orderSet ? [['Order set', r(order.orderSet)]] : []), ...(order.orderSetDeviation ? [['Left out of the set', `${order.orderSetDeviation.omitted.map(r).join(', ')} · ${r(order.orderSetDeviation.reason)}`]] : []), ...(order.repeat ? [['Repetition', h(t('Occurrence {index} of {count}', { index: order.repeat.index, count: order.repeat.count }))]] : []), ...(order.note ? [['Note', richText(order.note)]] : []), ...studyAnswerRows(order, record(), app.stamp, app.num), ...(order.additions.length ? [['Added by the filler', order.additions.map(item => `${r(item.label)} · ${h(item.by)}`).join('<br>')]] : []), ...(order.reason ? [['Reason', h(order.reason)]] : []), ...protocolRows(order.protocol, order.patientId), ...(order.ecg ? [['12-lead ECG', `${r(order.ecg.rhythm)} · ${app.num(order.ecg.rate)}/min · ${app.stamp(order.ecg.performedAt)} · ${h(order.ecg.by)}`], ['Interpretation', richText(order.ecg.interpretation)]] : []), ...(order.echo ? [['Transthoracic echocardiography', `${h(t('LVEF'))} ${app.num(order.echo.lvef)} % · ${app.stamp(order.echo.performedAt)} · ${h(order.echo.by)}`], ...(order.echo.findings ? [['Findings', richText(order.echo.findings)]] : []), ['Conclusion', richText(order.echo.conclusion)]] : []), ...(order.findings ? [['Result or findings', richText(order.findings)]] : []), ...(order.approvalChain?.length ? [['Approval chain', order.approvalChain.map(r).join(' → ')], ['Approved by', (order.approvals || []).map(entry => `${h(entry.by)} · ${r(entry.specialty)} · ${app.stamp(entry.at)}`).join('<br>')]] : [])];
  if (order.fasting) rows.push(['Fasting recorded', `${h(order.fasting.by)} · ${app.stamp(order.fasting.at)}`]);
  const custom = config().statuses.map(item => item.label);
  const act = (action, label, primary = false) => `<button class="${primary ? 'primary' : 'secondary'}-button" data-service-action="${action}" data-service-id="${h(order.id)}">${h(t(label))}</button>`;
  const fillerTools = filler && order.status !== 'Awaiting approval' ? `<div class="field-grid service-order-tools">${custom.length && order.status !== 'Requested' ? `<div class="order-inline-action">${field('Progress', select('service-status', 'Progress', custom.map(item => [item, r(item)]), custom.includes(order.status) ? order.status : custom[0]))}${act('status', 'Save status')}</div>` : ''}<div class="order-inline-action">${field('Add a service', searchableSelect('service-add', 'Add a service', serviceChoices(config()).filter(item => !isProcedureStudy(item)).map(item => [item.id, r(item.label)]), serviceChoices(config())[0].id))}${act('add', 'Add to order')}</div></div>` : '';
  const measurement = filler && monitoringKind(order.serviceId) && (monitoringKind(order.serviceId) !== 'weight' || fieldAccessLevel(me, 'weightKg') === 'write') ? `<label class="field">${h(t(monitoringKind(order.serviceId) === 'weight' ? 'Weight (kg)' : 'Urine output (mL)'))}<input id="service-measurement" ${decimalInput}/></label>` : '';
  const device = order.result ? `<h3>${h(t('Device measurements (demo)'))}</h3><dl class="source-details">${order.result.measurements.map(item => `<dt>${r(item.label)}</dt><dd>${app.num(item.value)} ${h(item.unit)}</dd>`).join('')}</dl><p>${h(t(order.result.source))} · ${app.stamp(order.result.importedAt)} · ${h(order.result.importedBy)}</p>${!order.result.noteId && canOrderServices(user()) ? act('result-note', 'Add device results to diary') : ''}` : filler && functionalMeasurements(order) && ['Accepted', 'In progress'].includes(order.status) ? act('import-result', 'Import functional device results (demo)') : '';
  // The performing nurse or doctor records the ECG when completing it; it may be taken at once.
  const ecg = filler && isEcg(order) && order.status !== 'Awaiting approval' ? `<fieldset class="stack"><legend>${h(t('12-lead ECG'))}</legend><div class="field-grid">${app.timeField('ecg-at', 'Time performed', getDemoNow())}${field('Rhythm', select('ecg-rhythm', 'Rhythm', ecgRhythms.map(item => [item, r(item)]), ecgRhythms[0]))}${field('Ventricular rate (/min)', `<input id="ecg-rate" ${decimalInput} aria-label="${h(t('Ventricular rate (/min)'))}"/>`)}</div>${field('Interpretation', `<textarea data-rich-text id="ecg-interpretation" aria-label="${h(t('Interpretation'))}" maxlength="2000" rows="3"></textarea>`)}</fieldset>` : '';
  const echo = filler && isEcho(order) && order.status !== 'Awaiting approval' ? `<fieldset class="stack"><legend>${h(t('Transthoracic echocardiography'))}</legend><div class="field-grid">${app.timeField('echo-at', 'Time performed', getDemoNow())}${field('Ejection fraction (LVEF, %)', `<input id="echo-lvef" ${decimalInput} aria-label="${h(t('Ejection fraction (LVEF, %)'))}"/>`)}</div>${field('Findings (chambers, valves, pericardium)', `<textarea data-rich-text id="echo-findings" aria-label="${h(t('Findings (chambers, valves, pericardium)'))}" maxlength="4000" rows="4"></textarea>`)}${field('Conclusion', `<textarea data-rich-text id="echo-conclusion" aria-label="${h(t('Conclusion'))}" maxlength="2000" rows="2"></textarea>`)}</fieldset>` : '';
  // F20: any other procedure is marked done with an optional result or findings, shown on the chart event.
  const generalDone = filler && !isEcg(order) && !isEcho(order) && !monitoringKind(order.serviceId) && !['Requested', 'Awaiting approval'].includes(order.status);
  const findings = generalDone ? `<div class="field-grid">${app.timeField('service-done-at', 'Time performed', getDemoNow())}${field('Room or place (optional)', `<input id="service-room" aria-label="${h(t('Room or place (optional)'))}" maxlength="120"/>`)}</div>` + field('Result or findings (optional)', `<textarea data-rich-text id="service-findings" aria-label="${h(t('Result or findings (optional)'))}" maxlength="2000" rows="3"></textarea>`) + (isProcedure(order) ? protocolFields() : '') : '';
  app.openDialog(order.label, `${app.patientIdentity()}<dl class="source-details">${rows.map(([label, content]) => `<dt>${h(t(label))}</dt><dd>${content}</dd>`).join('')}</dl>${renderOrderLifecycle('service', order)}${fillerTools}${measurement}${ecg}${echo}${findings}${device}${filler || approver || requester ? reasonInput('service-reason', 'Reason (declining or cancelling)') : ''}${orderGuides('service', id)}${commentThread('service', id, order.patientId)}${errorBox()}`,
    `<button class="secondary-button" data-label-print="order|service|${h(id)}">${h(t('Print order label'))}</button>${/dialys/i.test(order.label) && state().role === 'clinician' && ['doctor', 'resident', 'nurse'].includes(me?.role) ? `<button class="secondary-button" data-spc-new="dialysisSession">${h(t('Record dialysis session'))}</button>` : ''}${requester ? act('cancel', 'Cancel order') : ''}${filler || approver ? act('decline', 'Decline') : ''}${approver && order.status === 'Awaiting approval' ? act('approve', 'Approve', true) : ''}${filler && order.status === 'Requested' ? act('accept', 'Accept', true) : ''}${measurement ? act('measurement', 'Record measurement', true) : ecg ? act('done', 'Save ECG and mark done', true) : echo ? act('done', 'Save echocardiography and mark done', true) : generalDone ? act('done', 'Mark done', true) : ''}`, 'Service order');
}
function serviceAction(action, id) {
  const order = state().serviceOrders.find(item => item.id === id), reason = value('service-reason');
  if (action === 'measurement' && monitoringKind(order.serviceId) === 'weight' && fieldAccessLevel(user(), 'weightKg') !== 'write') return;
  if (action === 'decline' && !reason) return showError('Give a reason for declining.');
  let ecg;
  if (action === 'done' && isEcg(order)) try { ecg = { performedAt: app.readInputTime('#ecg-at'), rhythm: value('ecg-rhythm'), rate: Number(value('ecg-rate')), interpretation: value('ecg-interpretation') }; } catch (error) { return showError(error.message); }
  let echo;
  if (action === 'done' && isEcho(order)) try { echo = { performedAt: app.readInputTime('#echo-at'), lvef: Number(value('echo-lvef')), conclusion: value('echo-conclusion'), ...(value('echo-findings') ? { findings: value('echo-findings') } : {}) }; } catch (error) { return showError(error.message); }
  let performedAt, protocol;
  if (action === 'done' && !ecg && !echo && app.dialog.querySelector('#service-done-at')) try { performedAt = app.readInputTime('#service-done-at'); if (app.dialog.querySelector('#protocol-operator')) protocol = readProtocol(); } catch (error) { return showError(error.message); }
  const body = { expectedVersion: order.version, ...(ecg ? { ecg } : {}), ...(echo ? { echo } : {}), ...(action === 'measurement' ? { value: decimal(value('service-measurement')) } : {}), ...(action === 'done' && !ecg && !echo && value('service-findings') ? { findings: value('service-findings') } : {}), ...(performedAt ? { performedAt, ...(value('service-room') ? { room: value('service-room') } : {}) } : {}), ...(protocol ? { protocol } : {}), ...(action === 'status' ? { status: value('service-status') } : {}), ...(action === 'add' ? { serviceId: value('service-add') } : {}), ...(['decline', 'cancel'].includes(action) && reason ? { reason } : {}) };
  app.saveChange(`service-orders/${encodeURIComponent(id)}/${action}`, body, { 'import-result': 'Device measurements imported.', 'result-note': 'Device results added to diary.', measurement: 'Measurement recorded.', approve: 'Order approved.', accept: 'Order accepted.', status: 'Status saved.', done: 'Order done.', decline: 'Order declined.', cancel: 'Order cancelled.', add: 'Service added to the order.' }[action], { errorId: 'dialog-error', afterSave: () => ['status', 'add', 'import-result', 'result-note'].includes(action) && showServiceOrder(id) });
}
function showSetForm(id) {
  const set = config().sets.find(item => item.id === id), current = record();
  // Same-day sets without a bed (acute sets such as Sepsis) start today and default to urgent.
  const acute = !set.dayOffset && !set.bedNights, imaging = orderSetPlan(set, config()).some(item => item.kind === 'imaging') && asksPregnancy(current.patient);
  const extra = `${orderSetPlan(set, config()).some(item => item.kind === 'nursing') ? staffPicker('set-nurse', 'Nurse', people().filter(isNurse), (defaultNurse(people().filter(isNurse), record(), { teams: state().teams || [], assignments: state().assignments || [] }) || people().find(isNurse))?.id, { required: true }) : ''}${orderSetPlan(set, config()).some(item => item.kind === 'medication') ? field('Clinical override reason', '<input id="set-support" maxlength="300"/>') + field('Approval justification', '<input id="set-approval" maxlength="300"/>') + field('Allergy override reason', '<input id="set-allergy" maxlength="300"/>') : ''}<div class="field-grid">${field('Priority', select('set-priority', 'Priority', ['Routine', 'Urgent'].map(item => [item, h(t(item))]), acute ? 'Urgent' : 'Routine'))}${imaging ? field('Pregnancy status', select('set-pregnancy', 'Pregnancy status', [['', h(t('Choose'))], ...pregnancyStatuses.map(item => [item, h(t(item))])], '')) : ''}</div>`;
  app.openDialog(set.label, `<form id="set-form" class="stack" data-set="${h(set.id)}">${app.patientIdentity()}<p class="small muted">${h(t('Order set'))}: ${r(set.label)} · ${h(set.id)}</p><fieldset><legend>${h(t('Orders of the set'))}</legend><div class="choice-list">${listOf(set.items).map(item => `<label><input type="checkbox" name="set-item" value="${h(item)}" checked/> ${r(item)}</label>`).join('')}</div></fieldset><label class="field">${h(t('Reason for leaving orders out (deviation from the set)'))}<textarea id="set-deviation" aria-label="${h(t('Reason for leaving orders out (deviation from the set)'))}" rows="2" maxlength="500"></textarea></label><p class="small">${set.bedNights ? h(t('{nights} bed nights in {ward}', { nights: set.bedNights, ward: recordText(set.ward) })) : ''}</p><div class="field-grid">${field('Start date', `<input type="date" id="set-start" aria-label="${h(t('Start date'))}" value="${h(addDays(tallinnDate(getDemoNow()), acute ? 0 : 1))}" min="${tallinnDate(getDemoNow())}" required/>`)}${encounterSelect('set-encounter', current)}</div>${extra}${orderSetStudies(set, config()).filter(study => prerequisites(config(), study).length).map(study => `<fieldset data-set-study="${h(study.id)}"><legend>${r(study.label)}</legend><div class="field-grid">${prerequisiteFields(study, config(), {}, `set-${study.id}`, record())}</div></fieldset>`).join('')}<p class="small muted">${h(t('Every order of the set is created in one save; orders are planned {days} days after the start date and a bed is booked automatically when the set includes bed nights.', { days: set.dayOffset }))}</p>${errorBox()}</form>`, footer('set-form', 'Apply order set'), 'Order sets');
}

// ---- Consilium and tumour board ----
function showConsiliumForm() {
  const doctors = people().filter(joinsConsilium);
  app.openDialog('Consilium or tumour board', `<form id="consilium-form" class="stack">${app.patientIdentity()}${staffPicker('consilium-participants', 'Participants', doctors, doctors.some(person => person.id === user()?.id) ? [user().id] : [], { multiple: true })}<div class="field-grid">${app.timeField('consilium-at', 'Time', Date.parse(getDemoNow()) + 86400000)}${field('Place', `<input id="consilium-place" aria-label="${h(t('Place'))}" maxlength="120" required value="${h(t('Meeting room 2 or video call'))}"/>`)}${encounterSelect('consilium-encounter', record())}</div>${field('Question', `<textarea data-rich-text id="consilium-question" aria-label="${h(t('Question'))}" maxlength="2000" rows="4" required></textarea>`)}${errorBox()}</form>`, footer('consilium-form', 'Send invitations'), 'Consilium');
}
function showConsilium(id) {
  const item = state().consilia.find(entry => entry.id === id);
  if (!item) return;
  state().patientId = item.patientId;
  const me = user(), mine = item.participants.find(entry => entry.id === me?.id), open = item.status === 'Invited';
  const decisionForm = canRecordMdtDecision(item, me, getDemoNow()) ? field('MDT treatment plan', `<textarea id="consilium-plan" rows="3" maxlength="2000">${h(item.decision?.plan || '')}</textarea>`) + prerequisiteFields({ kind: 'mdt', label: 'MDT decision', unit: '' }, config(), item.decision?.fields || {}, 'mdt') : '';
  const decision = item.decision ? `<h3>${h(t('MDT decision'))}</h3><p class="epi-text">${h(item.decision.plan)}</p><dl class="source-details">${Object.entries(item.decision.fields).map(([key, value]) => `<dt>${r(key)}</dt><dd>${h(value)}</dd>`).join('')}</dl><p>${h(item.decision.by)} · ${app.stamp(item.decision.at)}</p>` : '';
  app.openDialog('Consilium or tumour board', `${app.patientIdentity()}<dl class="source-details"><dt>${h(t('Status'))}</dt><dd>${statusBadge(item.status)}</dd><dt>${h(t('Time'))}</dt><dd>${app.stamp(item.at)} · ${h(item.place)}</dd><dt>${h(t('Convened by'))}</dt><dd>${h(item.requester)}</dd><dt>${h(t('Question'))}</dt><dd>${richText(item.question)}</dd>${item.participants.map(entry => `<dt>${h(nameOf(entry.id))}</dt><dd>${entry.answer ? `${richText(entry.answer)} <span class="small muted">· ${app.stamp(entry.answeredAt)}</span>` : `<span class="muted">${h(t('No answer yet'))}</span>`}</dd>`).join('')}</dl>${open && mine && !mine.answer ? field('Your answer', `<textarea data-rich-text id="consilium-answer" aria-label="${h(t('Your answer'))}" maxlength="2000" rows="3"></textarea>`) : ''}${decision}${decisionForm}${errorBox()}`,
    `${decisionForm ? `<button class="primary-button" data-consilium-action="decision" data-consilium-id="${h(item.id)}">${h(t('Save MDT decision'))}</button>` : ''}<button class="secondary-button" data-consilium-ics="${h(item.id)}">${h(t('Calendar invitation (.ics)'))}</button>${open && item.requesterId === me?.id ? `<button class="secondary-button" data-consilium-action="cancel" data-consilium-id="${h(item.id)}">${h(t('Cancel consilium'))}</button>` : ''}${open && mine && !mine.answer ? `<button class="primary-button" data-consilium-action="answer" data-consilium-id="${h(item.id)}">${h(t('Save answer'))}</button>` : ''}`, 'Consilium');
}
// An iCalendar invitation with every participant as an attendee, downloaded by the browser.
// SIM16 4d: the patient's MDT meetings in the chart's discharge menu, where the team looked: invitees answer and the convener
// records the decision there. Doctors convene a new one from the same menu.
export function consiliumItems() {
  if (!app || state().role !== 'clinician' || !config()) return '';
  const me = user()?.id;
  return (state().consilia || []).filter(item => item.patientId === state().patientId && item.status !== 'Cancelled').map(item => menuItem('MDT meeting (consilium)', `data-consilium-open="${h(item.id)}"`,
    { state: `${app.stamp(item.at)} · ${item.status === 'Invited' && item.participants.some(entry => entry.id === me && !entry.answer) ? t('Your answer is needed') : recordText(item.status)}` })).join('')
    + (canAdmit(user()) ? menuItem('MDT meeting (consilium)', 'data-catalogue-item="consilium"', { glyph: 'plus' }) : '');
}
export function consiliumIcs(item, patientName, names) {
  const stamp = value => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const escape = value => String(value).replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//EHIS demo//Consilium//EN', 'METHOD:REQUEST', 'BEGIN:VEVENT', `UID:${item.id}@ehis.demo`, `DTSTAMP:${stamp(item.createdAt)}`, `DTSTART:${stamp(item.at)}`, `DTEND:${stamp(Date.parse(item.at) + 3600000)}`, `SUMMARY:${escape(`Consilium: ${patientName}`)}`, `LOCATION:${escape(item.place)}`, `DESCRIPTION:${escape(plainText(item.question))}`, `ORGANIZER;CN=${escape(item.requester)}:mailto:noreply@ehis.demo`, ...names.map(name => `ATTENDEE;CN=${escape(name)};ROLE=REQ-PARTICIPANT:mailto:noreply@ehis.demo`), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
function downloadIcs(id) {
  const item = state().consilia.find(entry => entry.id === id);
  const patient = app.records().find(entry => entry.patient.id === item.patientId)?.patient;
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([consiliumIcs(item, patient?.name || item.patientId, item.participants.map(entry => nameOf(entry.id)))], { type: 'text/calendar' })), download: `${item.id}.ics` });
  link.click();
  URL.revokeObjectURL(link.href);
}

function showSettings() {
  const keys = Object.keys(orderCatalogues(config())).filter(key => !bedCatalogueKeys.includes(key));
  const outbox = state().outbox || [];
  app.openDialog('Order catalogue settings', `<p class="small muted">${h(t('Catalogues drive the order forms, order sets, statuses, rejection reasons, notifications and the form library. Changes apply to new orders.'))}</p><div class="row wrap">${keys.map(key => `<button class="secondary-button" data-adm-edit="order-${key}">${h(t(orderCatalogues(config())[key].label))} <span class="small muted">(${config()[key].length})</span></button>`).join('')}</div><div class="eyebrow">${h(t('Notification outbox (demo)'))}</div><p class="small muted">${h(t('Messages are recorded here and never sent.'))}</p>${outbox.length ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Time'))}</th><th>${h(t('Event'))}</th><th>${h(t('Channel'))}</th><th>${h(t('Recipient'))}</th><th>${h(t('Message'))}</th><th>${h(t('Status'))}</th></tr></thead><tbody>${outbox.toReversed().slice(0, 30).map(item => `<tr><td>${app.stamp(item.at)}</td><td>${r(item.event)}</td><td>${r(item.channel)}</td><td>${h(item.to)}</td><td>${h(item.text)}</td><td>${r(item.status)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="empty small">${h(t('No messages yet.'))}</p>`}`, undefined, 'Administration');
}

// ---- Tasks: approvals, service orders to perform, consilium invitations and status changes of my orders ----
export function ordersTaskBlock() {
  if (!app || !config() || state().role !== 'clinician') return '';
  const me = user(), patientName = id => app.records().find(item => item.patient.id === id)?.patient.name || id;
  const row = (label, patientId, when, actions, detail = '') => `<article class="work-task"><div><strong>${label}</strong><p><button class="source-link" data-patient="${h(patientId)}">${h(patientName(patientId))}</button>${when ? ' · ' + app.stamp(when) : ''}</p>${detail ? `<p class="small muted">${detail}</p>` : ''}</div><div class="work-task-actions">${actions}</div></article>`;
  const approvals = [
    ...state().imagingOrders.filter(item => item.approvalState === 'Awaiting approval' && approversOf(null, item).includes(me?.id)).map(item => row(`${h(t('Approve order'))}: ${r(item.label)}`, item.patientId, item.createdAt, `<button class="primary-button" data-img-order="${h(item.id)}">${h(t('Open order'))}</button>`, h(item.requester))),
    ...(isAnaesthetist(me) ? (state().orIcu?.operations || []).filter(op => op.status === 'Requested' && needsAnaesthetist(op)).map(op => row(`${h(t('Approve operation'))}: ${r(op.label)}`, op.patientId, op.desiredDate ? op.desiredDate + 'T12:00:00Z' : op.requestedAt, `<button class="secondary-button" data-or-case="${h(op.id)}">${h(t('Open case'))}</button><button class="primary-button" data-approve-operation="${h(op.id)}">${h(t('Approve'))}</button>`, h(op.indication || ''))) : []),
    ...state().serviceOrders.filter(item => item.status === 'Awaiting approval' && approversOf(serviceChoices(config()).find(service => service.id === item.serviceId), item).includes(me?.id)).map(item => row(`${h(t('Approve order'))}: ${r(item.label)}`, item.patientId, item.plannedAt, `<button class="primary-button" data-service-open="${h(item.id)}">${h(t('Open order'))}</button>`, h(item.requester))),
  ];
  const perform = state().serviceOrders.filter(item => !closedServiceStatuses.includes(item.status) && item.status !== 'Awaiting approval' && fillsService(me, serviceChoices(config()).find(service => service.id === item.serviceId) || { filler: item.filler })).toSorted((a, b) => Date.parse(a.plannedAt) - Date.parse(b.plannedAt))
    .map(item => row(`${r(item.label)}${item.priority === 'Urgent' ? ` <span class="badge amber">${r(item.priority)}</span>` : ''}`, item.patientId, item.plannedAt, `${statusBadge(item.status)}<button class="secondary-button" data-service-open="${h(item.id)}">${h(t('Open order'))}</button>`, h(item.requester)));
  const invitations = state().consilia.filter(item => item.status === 'Invited' && item.participants.some(entry => entry.id === me?.id && !entry.answer)).map(item => row(h(t('Consilium or tumour board')), item.patientId, item.at, `<button class="primary-button" data-consilium-open="${h(item.id)}">${h(t('Open'))}</button>`, h(plainText(item.question))));
  // Status changes of orders I placed, newest first: anything past its first status.
  const updates = app.records().flatMap(entry => patientOrders(entry.patient.id, orderData()).filter(item => item.requesterId === me?.id && !['Awaiting collection', 'Scheduled', 'Requested', 'Booked', 'Invited', 'Awaiting approval', 'Ordered at another hospital', 'Ordered'].includes(item.status)).map(item => ({ ...item, patientId: entry.patient.id })))
    .toSorted((a, b) => (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0)).slice(0, 10).map(item => row(`${r(item.label)} ${statusBadge(item.status)}${item.reason ? ` · ${r(item.reason)}` : ''}`, item.patientId, item.time, `<button class="secondary-button" data-order-detail="${h(item.kind)}|${h(item.id)}" data-order-patient="${h(item.patientId)}">${h(t('Open'))}</button>`, h(t(orderKindLabels[item.kind]))));
  const cancellations = state().serviceOrders.filter(item => ['Cancelled', 'Declined'].includes(item.status) && app.records().some(record => record.patient.id === item.patientId && !record.restricted) && (item.requesterId === me?.id || fillsService(me, serviceChoices(config()).find(service => service.id === item.serviceId) || { filler: item.filler })))
    .toSorted((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt)).slice(0, 5).map(item => row(`${r(item.label)} ${statusBadge(item.status)}`, item.patientId, item.updatedAt || item.createdAt, `<button class="secondary-button" data-service-open="${h(item.id)}">${h(t('Open order'))}</button>`, `${item.reason ? r(item.reason) + ' · ' : ''}${h(t('Requesting clinician'))}: ${h(item.requester)} · ${h(t('Review the rejection or cancellation'))}`));
  const block = (title, items, actions = '') => items.length || actions ? `<section class="panel"><div class="panel-header"><h2>${h(t(title))}</h2><div class="row">${actions}<span class="badge neutral">${items.length}</span></div></div><div class="work-task-list">${items.join('') || `<p class="empty small">${h(t('No open work items.'))}</p>`}</div></section>` : '';
  return block('Approvals', approvals) + block('Service orders to perform', perform, ['nurse', 'physiotherapist'].includes(me?.role) ? studySchedulingButton() : '') + block('Recent cancelled or declined service orders', cancellations) + block('Consilium invitations', invitations) + block('Order updates', updates);
}

// Service orders (weighing, urine output and other monitoring) the nurse performs for one patient, due by today, beside the other timed tasks.
export function nurseServiceSection(patientId) {
  const me = user(), today = tallinnDate(getDemoNow());
  const items = state().serviceOrders.filter(item => item.patientId === patientId && !closedServiceStatuses.includes(item.status) && item.status !== 'Awaiting approval' && (!item.plannedAt || tallinnDate(item.plannedAt) <= today) && fillsService(me, serviceChoices(config()).find(service => service.id === item.serviceId) || { filler: item.filler }))
    .toSorted((a, b) => (Date.parse(a.plannedAt) || 0) - (Date.parse(b.plannedAt) || 0));
  const cancelled = state().serviceOrders.filter(item => item.patientId === patientId && ['Cancelled', 'Declined'].includes(item.status) && fillsService(me, serviceChoices(config()).find(service => service.id === item.serviceId) || { filler: item.filler })).toSorted((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt)).slice(0, 3);
  return (items.length ? `<div class="task-section"><h3>${h(t('Service orders'))}</h3><ul>${items.map(item => `<li><button class="dose-chip ${Date.parse(item.plannedAt) < Date.parse(getDemoNow()) ? 'missed' : 'planned'}" data-service-open="${h(item.id)}" data-dose-patient="${h(patientId)}">${item.plannedAt ? app.stamp(item.plannedAt) + ' · ' : ''}${r(item.label)} · ${r(item.status)}</button></li>`).join('')}</ul></div>` : '') + (cancelled.length ? `<div class="task-section"><h3>${h(t('Recent cancelled or declined service orders'))}</h3><ul>${cancelled.map(item => `<li><button class="text-button" data-service-open="${h(item.id)}" data-dose-patient="${h(patientId)}">${r(item.label)} · ${r(item.status)}</button>${item.reason ? ` · ${r(item.reason)}` : ''}<p class="small muted">${h(t('Requesting clinician'))}: ${h(item.requester)} · ${h(t('Review the rejection or cancellation'))}</p></li>`).join('')}</ul></div>` : '');
}

// ---- Laboratory work item: placer, times, specimen label and a reason when cancelling ----
export function staffItemExtras(item) {
  if (!app || !['laboratory', 'radiology'].includes(item.role)) return '';
  if (item.role === 'radiology') return renderOrderLifecycle('imaging', state().imagingOrders.find(order => order.id === item.imagingOrderId), item) + (['Released', 'Cancelled'].includes(item.status) ? '' : reasonSelect('staff-reason'));
  if (!item.orderId) return '';
  const addOn = addOnControls(state().orders.find(order => order.id === item.orderId), item);
  return `${renderOrderLifecycle('laboratory', state().orders.find(order => order.id === item.orderId), item)}${addOn}<dl class="source-details"><dt>${h(t('Order number'))}</dt><dd>${h(item.orderId)}</dd><dt>${h(t('Ordered by'))}</dt><dd>${h(item.requester || '–')}${item.orderedAt ? ` · ${app.stamp(item.orderedAt)}` : ''}</dd>${item.statusBy ? `<dt>${h(t('Last status by'))}</dt><dd>${h(item.statusBy)} · ${app.stamp(item.statusAt)}</dd>` : ''}${item.reason ? `<dt>${h(t('Cancellation reason'))}</dt><dd>${h(item.reason)}</dd>` : ''}</dl><button class="secondary-button" data-label-print="specimen|${h(item.orderId)}|${h(item.patientId)}">${h(t('Preview specimen label'))}</button>${['Released', 'Cancelled'].includes(item.status) ? '' : reasonSelect('staff-reason')}`;
}

// ---- Barcode labels, wristbands and scanning ----
const labelSetting = key => state().settings?.[key];
function wristbandHtml(patient) {
  const code = labelSetting('wristbandBarcode') === 'personalCode' && /^\d+$/.test(patient.personalCode) ? patient.personalCode : patient.id;
  const allergies = patient.allergies?.filter(item => item !== 'No known drug allergies') || [];
  return `<div class="wristband"><div><strong>${h(patient.name)}</strong><br>${labelSetting('labelBirthDate') !== 'hide' && patient.dob ? h(t('Born {date}', { date: app.date(patient.dob + 'T12:00:00Z', { year: 'numeric' }) })) + ' · ' : ''}${h(patient.personalCode)}<br>${h(patient.id)}${labelSetting('labelAllergies') !== 'hide' && allergies.length ? `<br><strong class="label-alert">${h(t('Allergy'))}: ${allergies.map(r).join(', ')}</strong>` : ''}</div>${barcodeSvg(code, { height: 40 })}</div>`;
}
function stickerHtml(patient, lines = [], code = patient.id) {
  return `<div class="label-sticker"><strong>${h(patient.name)}</strong><span>${h(patient.personalCode)}${labelSetting('labelLocation') !== 'hide' && patient.location?.ward ? ` · ${r(patient.location.ward)} ${h(patient.location.bed || '')}` : ''}</span>${lines.map(line => `<span>${line}</span>`).join('')}${barcodeSvg(code, { height: 34, module: 1.5 })}</div>`;
}
function showLabels() {
  const patient = record().patient;
  const awaiting = patientOrders(patient.id, orderData()).filter(item => item.kind === 'laboratory' && item.open);
  app.openDialog('Wristband and labels', `<div class="print-only"><span>${h(patient.name)}</span><span>${app.stamp(getDemoNow())}</span></div><div class="eyebrow">${h(t('Wristband'))}</div>${wristbandHtml(patient)}<div class="eyebrow">${h(t('Patient labels'))}</div><div class="label-sheet">${Array.from({ length: 6 }, () => stickerHtml(patient)).join('')}</div>${awaiting.length ? `<div class="eyebrow">${h(t('Specimen labels'))}</div><div class="label-sheet">${awaiting.map(item => specimenSticker(patient, item.id)).join('')}</div>` : ''}<p class="small muted">${h(t('Code 128 barcodes. Fields shown on labels are set by administrators in Settings.'))}</p>`, `<button class="primary-button" data-print-dialog>${h(t('Print'))}</button>`, 'Labels');
}
function specimenSticker(patient, orderId) {
  const order = state().orders.find(item => item.id === orderId && item.patientId === patient.id);
  // An urgent order, or its cito tests, is printed in bold on the tube.
  const urgent = order?.priority === 'urgent' ? h(t('Urgent')) : order?.urgentTestIds?.length ? `${h(t('Urgent'))}: ${h(order.urgentTestIds.map(id => recordText(tests[id].shortLabel)).join(', '))}` : '';
  const external = order && (order.labRoute || labRouteFor(order.testIds?.[0] || '')) === 'external';
  const update = external && state().staffUpdates.find(item => item.id === `order:${patient.id}:${order.id}`);
  const destination = external ? [`<strong>${h(labDestination({ labRoute: 'external', performingLabId: update?.performingLabId }))}</strong>`] : [];
  return order ? stickerHtml(patient, [`${h(order.id)} · ${r(order.specimen)}`, ...destination, h(order.tests.map(test => recordText(test)).join(', ')), app.stamp(order.scheduledAt), ...(urgent ? [`<strong class="label-alert">${urgent}</strong>`] : [])], order.id) : '';
}
function printLabel(spec) {
  const [type, ...rest] = spec.split('|');
  const patientId = type === 'specimen' ? (rest[1] || state().patientId) : state().patientId;
  const patient = app.records().find(item => item.patient.id === patientId)?.patient;
  if (!patient) return;
  const body = type === 'specimen' ? specimenSticker(patient, rest[0]) : (() => { const item = patientOrders(patient.id, orderData()).find(entry => entry.kind === rest[0] && entry.id === rest[1]); return stickerHtml(patient, [r(item.label), item.time ? app.stamp(item.time) : ''], item.id); })();
  if (!body) return;
  app.openDialog(type === 'specimen' ? 'Specimen label' : 'Order label', `<div class="label-sheet">${body}</div>`, `<button class="primary-button" data-print-dialog>${h(t('Print'))}</button>`, 'Labels', 'label-preview');
}
// Demo RFID tags: reader ids resolve to a wristband, a blood product unit and an implant.
export const demoRfidTags = [
  { tag: 'E2801160600002084A1B0001', kind: 'patient', id: 'DEMO-2048', label: 'Wristband · Maya Bennett' },
  { tag: 'E2801160600002084A1B0002', kind: 'patient', id: 'DEMO-2051', label: 'Wristband · Leo Anders' },
  { tag: 'E2801160600002084A1B0003', kind: 'product', id: 'RC-2026-0412', label: 'Red cell concentrate O+ · unit RC-2026-0412 · expires 18.12.2026' },
  { tag: 'E2801160600002084A1B0004', kind: 'product', id: 'IMP-HIP-7781', label: 'Hip prosthesis stem · lot 7781 · serial HS-55102' },
];
function showScan() {
  app.openDialog('Scan barcode', `<form id="scan-form" class="stack"><p class="small muted">${h(t('Scan a wristband, label or QR code, or type the code.'))}</p>${scanField('scan-code', 'Code', { attributes: 'maxlength="300" required' })}<details><summary>${h(t('Read RFID tag (demo)'))}</summary><div class="row wrap">${field('Tag near the reader', searchableSelect('rfid-tag', 'Tag near the reader', demoRfidTags.map(item => [item.tag, r(item.label)]), demoRfidTags[0].tag))}<button type="button" class="secondary-button" data-rfid-read>${h(t('Read tag'))}</button></div></details><div id="scan-result" aria-live="polite"></div>${errorBox()}</form>`, footer('scan-form', 'Open'), 'Barcode, QR and RFID');
  app.dialog.querySelector('#scan-code').focus();
}
// Opens what a scanned code names: a patient (record number or personal code) or an order of any type.
export function openScanned(input) {
  const code = readScan(input), rfid = demoRfidTags.find(item => item.tag === String(input).trim());
  if (rfid?.kind === 'product') { if (!app.dialog.open) showScan(); app.dialog.querySelector('#scan-result').innerHTML = `<p class="reversal-preview">${h(t('RFID tag {tag}', { tag: rfid.tag }))}: ${r(rfid.label)}</p>`; return true; }
  const wanted = (rfid?.id || code || '').toUpperCase();
  if (!wanted) return false;
  const records = app.records(), patient = records.find(item => item.patient.id.toUpperCase() === wanted || item.patient.personalCode === wanted);
  if (patient) { if (app.dialog.open) app.dialog.close(); if (state().role === 'clinician') app.openChart(patient.patient.id); else app.feedback(t('Scanned patient: {name}', { name: patient.patient.name })); app.render(); return true; }
  for (const entry of records) {
    const order = patientOrders(entry.patient.id, orderData()).find(item => item.id.toUpperCase() === wanted || item.accession?.toUpperCase() === wanted);
    if (!order) continue;
    if (state().role !== 'clinician') {
      if (order.staffItemId) app.showStaffItem(order.staffItemId, entry.patient.id);
      return true;
    }
    state().patientId = entry.patient.id;
    showOrderDetail(order.kind, order.id);
    return true;
  }
  return false;
}
const scanButton = () => `<button class="secondary-button" data-scan-open>${h(t('Scan barcode'))}</button>`;
export const worklistActions = () => app ? scanButton() : '';

// The discharge dialog lists the open orders a death will cancel, with the same confirmation box.
function deathPreview(destination) {
  const box = app.dialog.querySelector('#orders-death');
  box?.remove();
  if (destination !== 'Deceased') return;
  const open = patientOrders(state().patientId, orderData()).filter(item => item.open);
  if (!open.length) return;
  const confirm = app.dialog.querySelector('#adt-confirm') ? '' : `<label class="check-row"><input type="checkbox" id="adt-confirm" required/> ${h(t('Cancel these orders and record the death.'))}</label>`;
  app.dialog.querySelector('#adt-destination').closest('.field').insertAdjacentHTML('afterend', `<div class="reversal-preview" id="orders-death"><div class="eyebrow">${h(t('Open orders will be cancelled'))}</div><ul>${open.map(item => `<li>${item.label.startsWith(orderKindLabels[item.kind]) ? '' : h(t(orderKindLabels[item.kind])) + ': '}${r(item.label)}</li>`).join('')}</ul>${confirm}</div>`);
}

// Service orders and consilia on the chart's event list open their own dialogs.
export const openOrderEvent = event => event.serviceOrderId ? (showServiceOrder(event.serviceOrderId), true) : event.consiliumId ? (showConsilium(event.consiliumId), true) : false;
export function installOrders(context) {
  app = context;
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./orders.css', import.meta.url).href }));
  const click = event => {
    const target = event.target.closest('[data-order-prescribe], [data-order-guide], [data-order-guide-edit], [data-order-guide-remove], [data-order-guide-remove-confirm], [data-orders], [data-order-detail], [data-order-again], [data-order-saved], [data-catalogue-item], [data-instructions-print], [data-instructions-send], [data-order-set], [data-service-open], [data-service-action], [data-consilium-open], [data-consilium-action], [data-consilium-ics], [data-approve-operation], [data-label-print], [data-print-dialog], [data-scan-open], [data-rfid-read]');
    if (!target) return;
    const data = target.dataset;
    if (data.orderPrescribe) return app.showPrescription(data.orderPrescribe);
    if (data.orders) return ({ list: showOrderList, new: () => showNewOrder(), ecg: startEcg, interpreter: () => showServiceForm('services-interpreter'), settings: showSettings, labels: showLabels, forms: showForms, employer: () => showNewForm('forms-employer-certificate') })[data.orders]?.();
    if (data.orderSaved) { const saved = user()?.labFavorites?.find(item => item.id === data.orderSaved); if (saved) return app.showOrder({ testIds: saved.testIds, timing: 'now', priority: 'routine', reuse: { label: saved.name } }); return; }
    if (data.orderDetail) { if (data.orderPatient) state().patientId = data.orderPatient; const [kind, id] = data.orderDetail.split('|'); return showOrderDetail(kind, id); }
    if (data.orderAgain) {
      const [kind, id] = data.orderAgain.split('|');
      if (kind === 'laboratory') { const order = state().orders.find(item => item.id === id); return app.showOrder({ ...(order.testIds ? { testIds: order.testIds } : { panelId: order.panelId }), timing: 'now', priority: order.priority, indication: order.indication || '', reuse: { id, label: order.label, at: order.createdAt, by: order.requester } }); }
      const order = state().imagingOrders.find(item => item.id === id);
      const baseHospital = state().currentUser?.hospitalId || hospitals[0].id, activeHospital = state().hospitalId || baseHospital, desiredHospital = order.hospitalId || order.destinationId || baseHospital;
      trigger({ 'data-img-new': '' }); setValue('#img-destination', desiredHospital === activeHospital ? '' : desiredHospital);
      setValue('#img-study', imagingStudyOf(config(), order)?.id); setValue('#img-region', order.region); if (order.exam) setValue('#img-exam', order.exam);
      if (!order.destinationId && order.machineId) setValue('#img-slot-machine', order.machineId);
      const question = app.dialog.querySelector('#img-question'); if (question) question.value = order.question || '';
      app.dialog.querySelector('#img-form').insertAdjacentHTML('afterbegin', orderReuseNotice({ id, label: order.label, at: order.createdAt, by: order.requester }));
      return;
    }
    if (data.catalogueItem) return openCatalogueOrder(data.catalogueItem);
    if (data.orderGuide) return showOrderGuide(...data.orderGuide.split('|'));
    if (data.orderGuideEdit) { const guide = attachedGuide(data.orderGuideEdit); if (guide) return showOrderGuide(guide.kind, guide.orderId, guide.id); return; }
    if (data.orderGuideRemove) return showRemoveGuide(data.orderGuideRemove);
    if (data.orderGuideRemoveConfirm) { const guide = attachedGuide(data.orderGuideRemoveConfirm); if (!guide) return; return app.saveChange(`order-instructions/${encodeURIComponent(guide.id)}/remove`, { patientId: guide.patientId, expectedVersion: Number(data.orderGuideVersion) }, 'Preparation guide removed.', { errorId: 'dialog-error', afterSave: () => showOrderDetail(guide.kind, guide.orderId) }); }
    if (data.instructionsPrint) return printInstructions(data.instructionsPrint);
    if (data.instructionsSend) { const entry = catalogueEntry(data.instructionsSend); return app.saveChange('order-instructions/send', { patientId: state().patientId, label: entry.label, instructions: listOf(entry.instructions).join('\n') }, 'Instructions placed in the demo outbox.', { errorId: 'dialog-error' }); }
    if (data.orderSet) return showSetForm(data.orderSet);
    if (data.serviceOpen) return showServiceOrder(data.serviceOpen);
    if (data.serviceAction) return serviceAction(data.serviceAction, data.serviceId);
    if (data.consiliumOpen) return showConsilium(data.consiliumOpen);
    if (data.consiliumIcs) return downloadIcs(data.consiliumIcs);
    if (data.consiliumAction) {
      const item = state().consilia.find(entry => entry.id === data.consiliumId);
      return app.saveChange(`consilia/${encodeURIComponent(item.id)}/${data.consiliumAction}`, { expectedVersion: item.version, ...(data.consiliumAction === 'decision' ? { plan: value('consilium-plan'), fields: readPrerequisites(app.dialog, { kind: 'mdt', label: 'MDT decision', unit: '' }, config(), 'mdt') } : data.consiliumAction === 'answer' ? { text: value('consilium-answer') } : {}) }, data.consiliumAction === 'decision' ? 'MDT decision saved.' : data.consiliumAction === 'answer' ? 'Answer saved.' : 'Consilium cancelled.', { errorId: 'dialog-error' });
    }
    if (data.approveOperation) { const op = state().orIcu.operations.find(item => item.id === data.approveOperation); return app.quickChange(`operations/${encodeURIComponent(op.id)}/approve`, { expectedVersion: op.version }, 'Operation approved.'); }
    if (data.labelPrint) return printLabel(data.labelPrint);
    if (target.hasAttribute('data-print-dialog')) { document.body.classList.add('printing-document'); return print(); }
    if (target.hasAttribute('data-scan-open')) return showScan();
    if (target.hasAttribute('data-rfid-read')) { if (!openScanned(value('rfid-tag'))) showError('No patient or order has this code.') || app.feedback('No patient or order has this code.', true); }
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('change', event => {
    const id = event.target.id;
    if (id === 'order-guide-template') { const template = config().forms.find(item => item.id === event.target.value && item.signer === 'Not signed'); if (template) app.dialog.querySelector('#order-guide-text').value = guideTemplateText(template); }
    if (['service-id', 'service-day', 'service-priority'].includes(id)) syncServiceForm(id === 'service-id');
    if (id === 'service-every') syncServiceRepetition();
    if (event.target.name === 'service-weekday') app.dialog.querySelector('#service-weekday-error').hidden = true;
    if (id === 'orders-requester' && !event.target.value && app.dialog.querySelector('#orders-requester-search').value) return;
    if (['orders-kind', 'orders-open', 'orders-requester'].includes(id)) { state().orderFilter = { ...state().orderFilter, [{ 'orders-kind': 'kind', 'orders-open': 'open', 'orders-requester': 'requester' }[id]]: event.target.value }; showOrderList(); }
    if (event.target.name === 'set-item') { const set = config().sets.find(set => set.id === app.dialog.querySelector('#set-form')?.dataset.set); for (const study of orderSetStudies(set, config())) { const fields = app.dialog.querySelector(`[data-set-study="${CSS.escape(study.id)}"]`); if (fields) fields.disabled = ![...app.dialog.querySelectorAll('[name=set-item]:checked')].some(input => input.value === study.setLabel); } }
    if (id === 'adt-destination') deathPreview(event.target.value);
  });
  app.dialog.addEventListener('submit', event => {
    const form = event.target;
    if (!['order-guide-form', 'order-addon-form', 'order-same-sample-form', 'service-form', 'set-form', 'consilium-form', 'order-comment-form', 'scan-form'].includes(form.id)) return;
    event.preventDefault();
    if (form.id === 'order-guide-form') { const { kind, id, guide, version } = form.dataset; return app.saveChange(guide ? `order-instructions/${encodeURIComponent(guide)}/update` : 'order-instructions/send', { patientId: state().patientId, instructions: value('order-guide-text'), ...(guide ? { expectedVersion: Number(version) } : { kind, orderId: id, templateId: value('order-guide-template') }) }, guide ? 'Preparation guide updated.' : 'Instructions placed in the demo outbox.', { errorId: 'dialog-error', afterSave: () => showOrderDetail(kind, id) }); }
    if (form.id === 'order-same-sample-form') { const order = state().orders.find(row => row.id === form.dataset.id), chosen = [...form.querySelectorAll('[name=same-sample-test]:checked')].map(box => box.value); if (!chosen.length) return showError('Choose at least one test.', 'same-sample-error'); return app.saveChange('orders', { patientId: order.patientId, testIds: chosen, timing: 'now', priority: order.priority, sameSampleOf: order.id }, 'Ordered on the sample already taken.', { errorId: 'same-sample-error' }); }
    if (form.id === 'order-addon-form') { const order = state().orders.find(row => row.id === form.dataset.id); return app.saveChange(`orders/${encodeURIComponent(order.id)}/add-tests`, { expectedVersion: order.version || 1, testIds: [...form.querySelectorAll('[name=addon-test]:checked,[name=addon-count]:checked')].flatMap(box => box.value.split(' ')) }, 'Tests added to the specimen.', { errorId: 'addon-error' }); }
    if (form.id === 'service-form') return saveServiceForm();
    if (form.id === 'set-form') return app.saveChange(`order-sets/${encodeURIComponent(form.dataset.set)}/apply`, { patientId: state().patientId, encounterId: value('set-encounter'), startDate: value('set-start'), studyFields: Object.fromEntries(orderSetStudies(config().sets.find(set => set.id === form.dataset.set), config()).filter(study => !app.dialog.querySelector(`[data-set-study="${CSS.escape(study.id)}"]`)?.disabled).map(study => [study.id, readPrerequisites(app.dialog, study, config(), `set-${study.id}`)])), items: [...form.querySelectorAll('[name=set-item]:checked')].map(box => box.value), deviationReason: value('set-deviation'), priority: value('set-priority'), ...(form.querySelector('#set-nurse') ? { nurseId: value('set-nurse') } : {}), ...(value('set-support') ? { supportOverride: value('set-support') } : {}), ...(value('set-approval') ? { approvalReason: value('set-approval') } : {}), ...(value('set-allergy') ? { allergyOverride: value('set-allergy') } : {}), ...(form.querySelector('#set-pregnancy') ? { pregnancy: value('set-pregnancy') } : {}) }, 'Order set applied.', { errorId: 'dialog-error' });
    if (form.id === 'order-comment-form') {
      const { kind, id, patient } = form.dataset;
      return app.saveChange('order-comments', { patientId: patient, kind, orderId: id, text: value('order-comment') }, 'Comment added.', {
        errorId: 'order-comment-error', keepDialog: true,
        afterSave: () => {
          form.closest('.order-comments').outerHTML = commentThread(kind, id, patient);
          app.dialog.querySelector('#order-comment').focus({ preventScroll: true });
        },
      });
    }
    if (form.id === 'scan-form') { if (!openScanned(value('scan-code'))) showError('No patient or order has this code.') || app.feedback('No patient or order has this code.', true); return; }
    let at;
    try { at = app.readInputTime('#consilium-at'); } catch (error) { return showError(error.message); }
    app.saveChange('consilia', { patientId: state().patientId, encounterId: value('consilium-encounter'), participantIds: staffPickerValues(app.dialog, 'consilium-participants'), at, place: value('consilium-place'), question: value('consilium-question') }, 'Invitations sent.', { errorId: 'dialog-error' });
  });
  addEventListener('afterprint', () => document.body.classList.remove('printing-document'));
  // A keyboard-wedge scanner types a code in quick succession and ends with Enter; outside text fields that opens it.
  let buffer = '', last = 0;
  document.addEventListener('keydown', event => {
    if (document.activeElement?.closest('.camera-dialog') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || document.activeElement?.isContentEditable || event.ctrlKey || event.altKey || event.metaKey) { buffer = ''; return; }
    const now = performance.now();
    if (now - last > 500) buffer = '';
    last = now;
    if (event.key === 'Enter' && buffer.length >= 6) { const code = buffer; buffer = ''; if (openScanned(code)) event.preventDefault(); return; }
    if (event.key.length === 1) buffer += event.key;
  });
}
