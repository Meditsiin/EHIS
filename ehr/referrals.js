import { footer, richText, dictationButton, decimal, decimalInput, errorBox } from './views.js';
// Referrals and consultation requests, shared by the browser and the API.
import { consultationOrigin, consultationRoute } from './consultation-coverage.js';
import { allocationActions, consultationRole, routingText, supervisorNeedsAccess } from './consultation-queue.js';
import { staff } from './care-teams.js';
import { allows, referralAnswerKinds, isNurse } from './permissions.js';
import { reminderButton } from './reminder-view.js';
import { activeEncounter, getDemoNow } from './model.js';
import { staffPicker, staffPickerValues } from './staff-search.js';
export const referralPriorities = ['Routine', 'Same day', 'Urgent'];
const dueHours = { Routine: 72, 'Same day': 8, Urgent: 2 };
const openStatuses = ['Requested', 'Accepted'];
// Fictional specialty rotas: every member receives the specialty's requests, on the ward or in its outpatient clinic.
export const referralSpecialties = [
  { id: 'internal-medicine', label: 'Internal medicine', memberIds: ['demo-siim', 'demo-eleri'] },
  { id: 'cardiology', label: 'Cardiology', memberIds: ['demo-eleri', 'demo-peeter'] },
  { id: 'gastroenterology', label: 'Gastroenterology', memberIds: ['demo-siim'] },
  { id: 'physiotherapy', label: 'Physiotherapy', memberIds: ['demo-katrin'] },
  // SIM16: allied health rotas; each therapist answers with their own discipline's note.
  { id: 'speech-therapy', label: 'Speech and language therapy', memberIds: ['demo-slt'] },
  { id: 'occupational-therapy', label: 'Occupational therapy', memberIds: ['demo-ot'] },
  { id: 'dietetics', label: 'Dietetics', memberIds: ['demo-dietitian'] },
  { id: 'social-work', label: 'Social work', memberIds: ['demo-social'] },
  { id: 'clinical-nutrition', label: 'Clinical nutrition', memberIds: ['demo-siim'] },
  { id: 'orthopaedics', label: 'Orthopaedics and traumatology', memberIds: ['demo-mart', 'demo-ortho'] },
  { id: 'general-surgery', label: 'General surgery', memberIds: ['demo-mart'] },
  { id: 'oncology', label: 'Oncology', memberIds: ['demo-sirje'] },
  { id: 'anaesthesiology', label: 'Anaesthesiology', memberIds: ['demo-liis'] },
  { id: 'intensive-care', label: 'Intensive care', memberIds: ['demo-liis', 'demo-intensivist'] },
  { id: 'infectious-diseases', label: 'Infectious diseases', memberIds: ['demo-siim'] },
  { id: 'nephrology', label: 'Nephrology', memberIds: ['demo-mihkel'] },
  { id: 'vascular-surgery', label: 'Vascular surgery', memberIds: ['demo-mart'] },
  // SIM12 4O2: palliative care consultation (symptom control, goals of care, hospice).
  { id: 'palliative-care', label: 'Palliative care', memberIds: ['demo-eleri'] },
  // SIM14: the obstetrician and the neonatologist.
  { id: 'obstetrics', label: 'Obstetrics', memberIds: ['demo-helenorg'] },
  { id: 'neonatology', label: 'Neonatology', memberIds: ['demo-marko'] },
  // SIM17: the paediatrician.
  { id: 'paediatrics', label: 'Paediatrics', memberIds: ['demo-paed'] },
  // Psychiatry, with the clinical psychologist and the addiction counsellor answering with their own notes.
  { id: 'psychiatry', label: 'Psychiatry', memberIds: ['demo-psychiatrist'] },
  { id: 'psychology', label: 'Clinical psychology', memberIds: ['demo-psychologist'] },
  { id: 'addiction-counselling', label: 'Addiction counselling', memberIds: ['demo-addiction'] },
];
export const referralTargetTypes = ['specialty', 'colleague', 'outpatient', 'external'];
// Risk factors an outpatient (waiting list) referral can carry with its procedure.
export const referralRiskFactors = ['Anticoagulant or antiplatelet treatment', 'Previous gastrointestinal bleeding', 'Diabetes', 'Heart or lung disease', 'Kidney failure', 'Allergy to sedation or contrast', 'Pregnancy'];
// r5: fictional institutions outside the hospital; requests to them go through a demo exchange, answered by hand.
export const externalInstitutions = [{ id: 'lakeside', label: 'Uku General Hospital' }, { id: 'north-coast', label: 'Ilmarine General Hospital' }, { id: 'harbour-rehab', label: 'Koit General Hospital' }, { id: 'addiction-service', label: 'Outpatient addiction service (demo)' }, { id: 'liver-unit', label: 'University Liver Unit (demo)' }];

export const canRefer = user => allows(user, 'refer');
// SIM16 1a: a registered nurse asks allied health directly (the speech therapist after a failed swallow screen), as a ward consultation only.
export const alliedReferralIds = ['physiotherapy', 'speech-therapy', 'occupational-therapy', 'dietetics', 'social-work', 'psychology', 'addiction-counselling'];
export const refersAllied = user => !canRefer(user) && isNurse(user) && !user?.supervised;
export const canReferTo = (user, targetType, targetId) => canRefer(user) || refersAllied(user) && targetType === 'specialty' && alliedReferralIds.includes(targetId);
export const referralColleagues = user => staff.filter(person => ['doctor', 'resident', 'physiotherapist'].includes(person.role) && person.id !== user?.id);
// Organisation settings (settings.js) can change how soon each priority is due.
const dueSettings = { Routine: 'referralHoursRoutine', 'Same day': 'referralHoursSameDay', Urgent: 'referralHoursUrgent' };
export const referralHours = (priority, settings = {}) => settings[dueSettings[priority]] ?? dueHours[priority];
export const referralDue = (time, priority, settings = {}) => new Date(Date.parse(time) + referralHours(priority, settings) * 3600000).toISOString();
// In-hospital consultations are consultation requests; outpatient and external ones are referrals.
const consultation = referral => ['specialty', 'colleague'].includes(referral.targetType);
const specialty = id => referralSpecialties.find(item => item.id === id);
// SIM12 1G1/1D18: a service's requests reach its listed members and every doctor whose specialty is that service.
const serviceMembers = id => { const service = specialty(id); return service ? [...new Set([...service.memberIds, ...staff.filter(person => ['doctor', 'resident'].includes(person.role) && person.specialty === service.label).map(person => person.id)])] : []; };
export const referralRecipients = referral => referral.routing ? referral.routing.recipientIds : referral.targetType === 'colleague' ? [referral.targetId] : referral.targetType === 'external' ? [] : serviceMembers(referral.targetId);
export const isReferralRecipient = (referral, user) => Boolean(user) && referralRecipients(referral).includes(user.id);
export const isOpenConsultationRecipient = (referral, user) =>
  consultation(referral) && openStatuses.includes(referral.status) && isReferralRecipient(referral, user);
// Recipients forward; the requester can also redirect a request nobody has accepted yet (an ignored consultation).
export const canForwardReferral = (referral, user) => isReferralRecipient(referral, user) || Boolean(user) && referral.requesterId === user.id && referral.status === 'Requested';
export const referralOverdue = (referral, now = getDemoNow()) => openStatuses.includes(referral.status) && Date.parse(referral.dueAt) < Date.parse(now);
// English record text; the browser translates each part separated by " · ".
const targetName = referral => referral.targetType === 'colleague' ? staff.find(person => person.id === referral.targetId)?.name || referral.targetId : referral.targetType === 'external' ? externalInstitutions.find(item => item.id === referral.targetId)?.label || referral.targetId : (specialty(referral.targetId)?.label || referral.targetId) + (referral.consultantId ? ` · ${staff.find(person => person.id === referral.consultantId)?.name || referral.consultantId}` : '');
// X32: a request to a service may name one of its doctors; every member still receives it.
export const serviceConsultants = (targetType, targetId) => ['specialty', 'outpatient'].includes(targetType) ? staff.filter(person => serviceMembers(targetId).includes(person.id)) : [];
// X47: the patient's open requests to the same service or colleague, shown before a second one is sent.
export const openDuplicateReferrals = (referrals = [], patientId, targetType, targetId) => referrals.filter(item => item.patientId === patientId && item.targetType === targetType && item.targetId === targetId && openStatuses.includes(item.status));
export const referralLabel = (referral, prefix = referral.targetType === 'outpatient' ? 'Outpatient referral' : referral.targetType === 'external' ? 'External consultation' : 'Consultation request') => `${prefix} · ${targetName(referral)}`;

const eventStatus = { Requested: 'Ordered', Accepted: 'Ordered', Answered: 'Done', Declined: 'Cancelled', Cancelled: 'Cancelled', Removed: 'Cancelled' };
export function referralEvents(referrals, patientId) {
  return referrals.filter(item => item.patientId === patientId).map(item => ({
    id: `referral-${item.id}`, patientId, encounterId: item.encounterId, time: item.createdAt, type: 'referral', referralId: item.id,
    label: referralLabel(item), status: eventStatus[item.status], question: item.question, detail: `${item.status} · ${item.priority} · ${item.requester}`,
  }));
}

// Open outpatient referrals that scheduling can book from (not yet booked), most urgent first, then oldest first.
export function openReferrals(referrals = [], { specialtyId, patientId } = {}) {
  return referrals.filter(item => item.targetType === 'outpatient' && openStatuses.includes(item.status) && !item.appointmentId && (!specialtyId || item.targetId === specialtyId) && (!patientId || item.patientId === patientId))
    .toSorted((a, b) => referralPriorities.indexOf(b.priority) - referralPriorities.indexOf(a.priority) || Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

// Tasks / Worklist items: recipients see open requests; requesters see answers and declines until they acknowledge them.
export function referralWorkItems(referrals = [], user) {
  if (!user) return [];
  return referrals.flatMap(item => {
    const base = { id: item.id, referralId: item.id, patientId: item.patientId, assignedTo: user.id, kind: 'referral', priority: item.priority, referralStatus: item.status, body: item.question, createdAt: item.createdAt, dueAt: item.dueAt, version: item.version };
    if (item.requesterId === user.id && ['Answered', 'Declined'].includes(item.status)) {
      return [{ ...base, label: referralLabel(item, item.status === 'Answered' ? 'Consultation answered' : 'Referral declined'), status: item.acknowledgedAt ? 'done' : 'open', body: item.status === 'Declined' ? item.reason : item.question }];
    }
    return (isReferralRecipient(item, user) || consultationRole(item,user)) ? [{ ...base, ...(item.routing ? {routedConsultation:true} : {}), ...(isReferralRecipient(item, user) ? { recipient: true } : {}), label: referralLabel(item), status: openStatuses.includes(item.status) ? 'open' : 'done' }] : [];
  });
}

// Browser views. ctx carries the app's helpers: state, record(), h, t, r, stamp, icon, openDialog, saveChange, patientIdentity, showNoteComposer, dialog.
const overdueBadge = (referral, { h, t }) => referralOverdue(referral) ? `<span class="badge amber">${h(t('Overdue'))}</span>` : '';
export function referralTaskActions(item, { h, t, r, state }) {
  return `${overdueBadge({ status: item.referralStatus, dueAt: item.dueAt }, { h, t })}<span class="badge ${item.priority === 'Routine' ? 'neutral' : 'amber'}">${r(item.priority)}</span><span class="badge neutral">${r(item.referralStatus)}</span><button class="text-button" data-history="${h(item.id)}" data-history-type="referral" data-history-patient="${h(item.patientId)}">${h(t('Revision history'))}</button><button class="secondary-button" data-referral="${h(item.id)}">${h(t('Open referral'))}</button>${item.recipient && item.referralStatus === 'Requested' ? `<button class="secondary-button" data-referral-action="accept" data-referral-id="${h(item.id)}">${h(t('Accept'))}</button>` : ''}${item.recipient && state?.currentUser?.role === 'physiotherapist' ? `<button class="secondary-button" data-spc-rehab="${h(item.patientId)}">${h(t('Rehabilitation plan'))}</button>` : ''}`;
}

// r5: extra fields configured in the order catalogue for a form ("Consultation", also "Aftercare" in care transitions).
const consultationFieldList = (state, form = 'Consultation') => (state.orderConfig?.fields || []).filter(item => item.form === form);
export function consultationFieldInputs({ state, r }, form) {
  return consultationFieldList(state, form).map((item, index) => item.type === 'Yes/No'
    ? `<label class="check-row"><input type="checkbox" data-referral-field="${index}" ${item.required === 'Yes' ? 'required' : ''}/>${r(item.label)}</label>`
    : `<label class="field">${r(item.label)}${item.required === 'Yes' ? ' *' : ''}<input data-referral-field="${index}" ${item.type === 'Number' ? decimalInput : 'maxlength="200"'} ${item.required === 'Yes' ? 'required' : ''}/></label>`).join('');
}
export function readConsultationFields(state, dialog, form) {
  return Object.fromEntries(consultationFieldList(state, form).map((item, index) => { const input = dialog.querySelector(`[data-referral-field="${index}"]`); return [item.label, item.type === 'Yes/No' ? input.checked : item.type === 'Number' ? (input.value === '' ? '' : decimal(input.value)) : input.value.trim()]; }).filter(([, value]) => value !== '' && value !== false));
}
function installReferralTarget(ctx, id) {
  const target = ctx.dialog.querySelector('#' + id), picker = ctx.dialog.querySelector(`[data-staff-picker="${id}-colleague"]`);
  const sync = () => {
    const named = target.value === 'colleague';
    picker.hidden = !named;
    picker.querySelector('[data-staff-search]').disabled = !named;
  };
  target.addEventListener('change', sync);
  sync();
}
function readReferralTarget(ctx, id) {
  const target = ctx.dialog.querySelector('#' + id)?.value || ':';
  if (target !== 'colleague') return target.split(':');
  const person = staffPickerValues(ctx.dialog, id + '-colleague')[0];
  if (!person) { ctx.dialog.querySelector('#' + id + '-colleague-search').reportValidity(); return null; }
  return ['colleague', person];
}
// A consult requested from an emergency visit defaults to Urgent; other visits to Routine.
export const visitPriority = (record, encounterId) => record.encounters.find(item => item.id === encounterId)?.type === 'Emergency' ? 'Urgent' : 'Routine';
function showReferralForm(ctx) {
  const { state, h, t, r } = ctx, record = ctx.record();
  const alliedOnly = refersAllied(state.currentUser);
  if (state.role !== 'clinician' || !canRefer(state.currentUser) && !alliedOnly) return;
  const encounterId = record.encounters.some(item => item.id === state.encounterId) ? state.encounterId : (activeEncounter(record) || record.encounters[0]).id;
  const group = (label, items) => `<optgroup label="${h(t(label))}">${items.map(([value, text]) => `<option value="${h(value)}">${text}</option>`).join('')}</optgroup>`;
  const targets = group('Ward consultation', referralSpecialties.filter(item => !alliedOnly || alliedReferralIds.includes(item.id)).map(item => [`specialty:${item.id}`, `${r(item.label)} · ${h(t('Ward consultation'))}`])) + (alliedOnly ? '' : `<option value="colleague">${h(t('Named colleague'))}</option>` + group('Outpatient clinic', referralSpecialties.map(item => [`outpatient:${item.id}`, `${r(item.label)} · ${h(t('Outpatient clinic'))}`])) + group('External institution (demo)', externalInstitutions.map(item => [`external:${item.id}`, r(item.label)])));
  ctx.openDialog('New referral', `<form id="referral-form" class="note-form">${ctx.patientIdentity()}<div class="field-grid"><label class="field">${h(t('Send to'))}<span class="select-wrap"><select data-searchable id="referral-target" aria-label="${h(t('Send to'))}">${targets}</select></span></label>${staffPicker('referral-target-colleague', 'Named colleague', referralColleagues(state.currentUser), null, { required: true })}<label class="field">${h(t('Named consultant (optional)'))}<span class="select-wrap"><select id="referral-consultant" aria-label="${h(t('Named consultant (optional)'))}"></select></span></label><label class="field">${h(t('Priority'))}<span class="select-wrap"><select id="referral-priority" aria-label="${h(t('Priority'))}">${referralPriorities.map(item => `<option value="${h(item)}"${item === visitPriority(record, encounterId) ? ' selected' : ''}>${r(item)} · ${h(t('within {hours} h', { hours: referralHours(item, state.settings) }))}</option>`).join('')}</select></span></label></div><div id="referral-routing" class="small"></div><div id="referral-duplicate"></div><label class="field">${h(t('Encounter'))}<span class="select-wrap"><select data-searchable id="referral-encounter" aria-label="${h(t('Encounter'))}">${record.encounters.map(item => `<option value="${h(item.id)}" ${item.id === encounterId ? 'selected' : ''}>${r(item.label)}</option>`).join('')}</select></span></label><label class="field">${h(t('Question'))}<textarea data-rich-text id="referral-question" aria-label="${h(t('Question'))}" maxlength="2000" rows="5" required></textarea></label>${dictationButton('referral-question')}<fieldset id="referral-waiting-list" class="field"><legend>${h(t('Waiting list (outpatient clinic only)'))}</legend><label class="field">${h(t('Procedure'))}<input id="referral-procedure" aria-label="${h(t('Procedure'))}" maxlength="120" autocomplete="off"/></label><div class="choice-list">${referralRiskFactors.map(item => `<label><input type="checkbox" name="referral-risk" value="${h(item)}"/><span>${r(item)}</span></label>`).join('')}</div></fieldset>${consultationFieldInputs(ctx)}${errorBox('referral-error')}</form>`, footer('referral-form', 'Send referral'), 'Referral');
  installReferralTarget(ctx, 'referral-target');
  const target = ctx.dialog.querySelector('#referral-target'), sync = () => syncReferralForm(ctx);
  target.addEventListener('change', sync);
  ctx.dialog.querySelector('#referral-encounter').addEventListener('change', event => {
    const priority = ctx.dialog.querySelector('#referral-priority');
    if (!priority.dataset.picked) priority.value = visitPriority(record, event.target.value);
    sync();
  });
  ctx.dialog.querySelector('#referral-priority').addEventListener('change', event => { event.target.dataset.picked = 'true'; });
  ctx.dialog.querySelector('[data-staff-value="referral-target-colleague"]')?.addEventListener('change', sync);
  sync();
  ctx.dialog.querySelector('#referral-question').focus();
}
// The chosen service's doctors to name, and a warning (not a stop) when the patient already has an open request to it.
function syncReferralForm(ctx) {
  const { state, h, t, r, stamp } = ctx, [type, id] = ctx.dialog.querySelector('#referral-target').value.split(':');
  const origin = consultationOrigin(ctx.record(),ctx.dialog.querySelector('#referral-encounter').value,state.currentUser);
  const route = consultationRoute({targetType:type,targetId:id,origin},[...(state.teamwork?.coverage || []), ...(state.teamwork?.absences || [])],state.demoUsers);
  ctx.dialog.querySelector('#referral-routing').innerHTML = route ? routingText(route,state) : '';
  ctx.dialog.querySelector('#referral-waiting-list').hidden = type !== 'outpatient';
  const select = ctx.dialog.querySelector('#referral-consultant'), members = route ? [] : serviceConsultants(type, id);
  if (select.dataset.target !== `${type}:${id}`) {
    select.dataset.target = `${type}:${id}`;
    select.innerHTML = `<option value="">${h(t('Any doctor of the service'))}</option>${members.map(person => `<option value="${h(person.id)}">${h(person.name)}</option>`).join('')}`;
    select.closest('.field').hidden = !members.length;
  }
  const targetId = type === 'colleague' ? staffPickerValues(ctx.dialog, 'referral-target-colleague')[0] : id;
  const open = openDuplicateReferrals(state.referrals, state.patientId, type, targetId);
  ctx.dialog.querySelector('#referral-duplicate').innerHTML = open.length ? `<ul class="imaging-warnings" role="alert">${open.map(item => `<li class="warn">${h(t('The patient already has an open request here'))}: ${r(referralLabel(item))} · ${r(item.status)} · ${h(item.requester)} · ${stamp(item.createdAt)} <button type="button" class="text-button" data-referral="${h(item.id)}">${h(t('Open request'))}</button></li>`).join('')}</ul>` : '';
}

function showReferral(id, ctx) {
  const { state, h, t, r, stamp } = ctx;
  const referral = state.referrals.find(item => item.id === id);
  if (!referral) return;
  // The dialog and an answer work in the referred patient's chart, also from the cross-patient task list.
  state.patientId = referral.patientId;
  const record = ctx.record(), user = state.currentUser, open = openStatuses.includes(referral.status);
  const recipient = isReferralRecipient(referral, user), requester = referral.requesterId === user?.id;
  const note = referral.noteId && record.notes.find(item => item.id === referral.noteId);
  const pending = pendingAnswer(referral, record.notes);
  const encounter = record.encounters.find(item => item.id === referral.encounterId);
  const rows = [
    ...(referral.routing ? [['Consultation coverage',routingText(referral.routing,state)]] : []),
    ['Send to', referral.targetType === 'outpatient' ? r(`Outpatient clinic · ${targetName(referral)}`) : r(targetName(referral))],
    ['Priority', r(referral.priority)], ['Status', pending ? `${r(referral.status)} · ${h(pending.status === 'Draft' ? t('Answer saved as a draft, not sent yet') : t('Answer awaiting the supervisor’s signature'))}` : r(referral.status)], ['Due time', `${stamp(referral.dueAt)} ${overdueBadge(referral, ctx)}`],
    ['Requested by', `${h(referral.requester)} · ${stamp(referral.createdAt)}`],
    ['Encounter', r(encounter?.label || referral.encounterId || '—')],
    ...(referral.procedure ? [['Procedure', h(referral.procedure)]] : []), ...(referral.riskFactors ? [['Risk factors', referral.riskFactors.map(r).join(', ')]] : []),['Question', richText(referral.question)],
    ...(note ? [['Answer', `${h(note.author)} · ${stamp(note.time)}${note.status === 'Voided' ? ` · ${r(note.status)}` : ''}${richText(note.body)}`]] : []),
    ...(referral.reply ? [['Referral reply', `<span class="badge ${referral.reply.status === 'Accepted' ? 'teal' : 'amber'}">${h(t(referral.reply.status === 'Accepted' ? 'Reply sent' : 'Reply not sent'))}</span> ${h(t('Health information system'))} · ${h(referral.reply.messageId)} · ${stamp(referral.reply.at)}`]] : []),
    ...(referral.reason ? [[referral.status === 'Declined' ? 'Reason for declining' : referral.status === 'Removed' ? 'Reason for removal' : 'Cancellation reason', h(referral.reason)]] : []),
    ...Object.entries(referral.fields || {}).map(([label, value]) => [label, h(typeof value === 'boolean' ? t(value ? 'Yes' : 'No') : value)]),
    ...(referral.exchange ? [['Sent through', `${r(referral.exchange.system)} · ${r(referral.exchange.status)}`]] : []),
    ...(referral.externalAnswer ? [['Answer', richText(referral.externalAnswer)]] : []),
    ...(referral.forwards || []).map(item => ['Forwarded', `${h(item.by)} · ${stamp(item.at)} · ${r(targetName({ ...item.from }))}<br>${h(item.note)}`]),
  ];
  const act = (action, label, primary = false) => `<button class="${primary ? 'primary' : 'secondary'}-button" data-referral-action="${action}" data-referral-id="${h(referral.id)}">${h(t(label))}</button>`;
  // r5: a recipient forwards to another filler; the requester of an external consultation records its answer (demo exchange).
  const forward = canForwardReferral(referral, user) && open ? `<details class="referral-forward"><summary>${h(t('Forward to another filler'))}</summary><label class="field">${h(t('Send to'))}<span class="select-wrap"><select data-searchable id="referral-forward-target" aria-label="${h(t('Send to'))}">${referralSpecialties.map(item => `<option value="specialty:${h(item.id)}">${r(item.label)}</option>`).join('')}<option value="colleague">${h(t('Named colleague'))}</option></select></span></label>${staffPicker('referral-forward-target-colleague', 'Named colleague', referralColleagues(user), null, { required: true })}<label class="field">${h(t('Note'))}<input id="referral-forward-note" aria-label="${h(t('Note'))}" maxlength="500"/></label><button class="secondary-button" data-referral-action="forward" data-referral-id="${h(referral.id)}">${h(t('Forward'))}</button></details>` : '';
  const external = requester && open && referral.targetType === 'external' ? `<label class="field">${h(t('Answer from the external institution'))}<textarea data-rich-text id="referral-external-answer" aria-label="${h(t('Answer from the external institution'))}" maxlength="2000" rows="3"></textarea></label><button class="secondary-button" data-referral-action="external-answer" data-referral-id="${h(referral.id)}">${h(t('Record external answer (demo)'))}</button>` : '';
  // SIM13 0S13: a consultation note already signed without the request is linked as its answer instead of writing it again.
  const linkable = recipient && open && !pending && (!referral.routing || referral.status === 'Accepted') ? record.notes.filter(item => item.status === 'Signed' && item.authorId === user?.id && referralAnswerKinds.includes(item.kind) && !state.referrals.some(other => other.noteId === item.id)) : [];
  const link = linkable.length ? `<details class="referral-forward" open><summary>${h(t('Link a signed note as the answer'))}</summary><label class="field">${h(t('Note'))}<span class="select-wrap"><select id="referral-link-note" aria-label="${h(t('Note'))}">${linkable.toReversed().map(item => `<option value="${h(item.id)}">${stamp(item.time)} · ${h(String(item.body || '').replace(/<[^>]*>/g, ' ').trim().slice(0, 60))}</option>`).join('')}</select></span></label><button class="secondary-button" data-referral-action="link-note" data-referral-id="${h(referral.id)}">${h(t('Link as answer'))}</button></details>` : '';
  const reason = open && (recipient || requester) ? `<label class="field">${h(t(recipient ? 'Reason for declining' : 'Cancellation reason (optional)'))}<textarea id="referral-reason" aria-label="${h(t('Reason'))}" maxlength="500" rows="2"></textarea></label>` : '';
  const actions = [
    consultation(referral) ? reminderButton(user, referral.patientId) : '',
    allocationActions(referral,user),
    supervisorNeedsAccess(referral,pending,user) ? `<button class="primary-button" data-edit-note="${h(pending.id)}">${ctx.icon('edit')}${h(t('Update note audience'))}</button>` : '',
    pending?.canSign ? `<button class="primary-button" data-note="${h(pending.id)}">${h(t('Review answer'))}</button>` : '',
    recipient && referral.status === 'Requested' ? act('accept', 'Accept') : '',
    recipient && open ? act('decline', 'Decline') : '',
    requester && open ? act('cancel', consultation(referral) ? 'Cancel request' : 'Cancel referral') : '',
    requester && ['Answered', 'Declined'].includes(referral.status) && !referral.acknowledgedAt ? act('acknowledge', 'Acknowledge', true) : '',
    // A saved draft answer is reopened rather than started again; an answer awaiting countersignature needs nothing more here.
    recipient && open && (!referral.routing || referral.status === 'Accepted') && pending?.status !== 'Awaiting signature' ? `<button class="primary-button" data-referral-answer="${h(referral.id)}">${h(pending && pending.authorId === user?.id ? t('Continue answer') : t('Answer'))}</button>` : '',
    (recipient || requester) && referral.targetType === 'outpatient' ? `<button class="secondary-button" data-spc-screening="${h(referral.id)}">${h(t('Register screening'))}</button>` : '',
  ].join('');
  // SIM13 4A3: two open requests to the same service differ by when they were sent.
  ctx.openDialog(`${referralLabel(referral)} · ${stamp(referral.createdAt)}`, `${ctx.patientIdentity()}<dl class="source-details">${rows.map(([label, value]) => `<dt>${h(t(label))}</dt><dd>${value}</dd>`).join('')}</dl>${forward}${link}${external}${reason}${errorBox('referral-error')}`, `<button class="secondary-button" data-history="${h(referral.id)}" data-history-type="referral" data-history-patient="${h(referral.patientId)}">${h(t('Revision history'))}</button>${actions}`, consultation(referral) ? 'Consultations' : 'Referral');
  if (forward) installReferralTarget(ctx, 'referral-forward-target');
}

// SIM13 0S3: a consultation note started outside a request offers the patient's open requests to its author, so the answer is linked.
export function openRequestsNotice({ state, h, t, r }, hidden) {
  const items = (state.referrals || []).filter(item => item.patientId === state.patientId && isOpenConsultationRecipient(item, state.currentUser));
  return items.length ? `<div id="note-open-requests" class="feedback warning" ${hidden ? 'hidden' : ''}><span>${h(t('This patient has an open consultation request for you. Answer it to link the note:'))}</span> ${items.map(item => `<button type="button" class="secondary-button" ${!item.routing || item.status === 'Accepted' ? 'data-referral-answer' : 'data-referral'}="${h(item.id)}">${r(referralLabel(item))}</button>`).join(' ')}</div>` : '';
}

// Tasks: the requester's own referrals still waiting for an answer, overdue ones marked.
export function requestedReferralsPanel(ctx, patientName) {
  const { state, h, t, r, stamp } = ctx;
  const items = (state.referrals || []).filter(item => item.requesterId === state.currentUser?.id && openStatuses.includes(item.status)).toSorted((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
  return items.length ? `<section class="panel"><div class="panel-header"><h2>${h(t('My referrals awaiting an answer'))}</h2></div><div class="work-task-list">${items.map(item => `<article class="work-task"><div><strong>${r(referralLabel(item))}</strong><p><button class="source-link" data-patient="${h(item.patientId)}">${h(patientName(item.patientId))}</button> · ${h(t('Due time'))} ${stamp(item.dueAt)}</p></div><div class="work-task-actions">${referralTaskActions({ ...item, referralStatus: item.status }, ctx)}</div></article>`).join('')}</div></section>` : '';
}

// F145: a consultation note saved with the referral but not yet signed; the referral is answered when the note is signed.
export const pendingAnswer = (referral, notes = []) => notes.find(note => note.pendingReferralId === referral.id && (!referral.routing || note.authorId === referral.handledById) && ['Draft', 'Awaiting signature'].includes(note.status)) || null;

// Answering opens the documentation editor as a consultation note linked to the referral.
function answerReferral(id, ctx) {
  const { state, h, t } = ctx;
  const referral = state.referrals.find(item => item.id === id);
  if (!referral) return;
  state.patientId = referral.patientId;
  const draft = pendingAnswer(referral, ctx.record().notes);
  // SIM17 REF-TEXT: answering from an open note composer keeps the text already typed there.
  const typed = ctx.dialog.open && ctx.dialog.querySelector('#note-form #note-body')?.value || null;
  ctx.showNoteComposer('consultation', draft?.status === 'Draft' && draft.authorId === state.currentUser?.id ? draft : null, referral, typed);
  const kind = ctx.dialog.querySelector('#note-kind');
  if (!kind) return;
  kind.disabled = true;
  ctx.dialog.querySelector('#note-form .field-grid').insertAdjacentHTML('beforebegin', `<div class="small"><strong>${h(t('Question'))}:</strong>${richText(referral.question)}<span class="muted">${h(referral.requester)}</span></div>`);
}

const consultationMessages = { accept: 'Consultation request accepted.', decline: 'Consultation request declined.', cancel: 'Consultation request cancelled.', forward: 'Consultation request forwarded.', 'link-note': 'Note linked as the answer.' };
const messages = { 'link-note': 'Note linked as the answer.', accept: 'Referral accepted.', decline: 'Referral declined.', cancel: 'Referral cancelled.', acknowledge: 'Answer acknowledged.', forward: 'Referral forwarded.', 'external-answer': 'Answer recorded.' };
// Returns true when the click belonged to a referral control.
export function handleReferralClick(target, ctx) {
  const { dataset } = target;
  if (dataset.action === 'new-referral') { showReferralForm(ctx); return true; }
  if (dataset.referral) { showReferral(dataset.referral, ctx); return true; }
  if (dataset.referralAnswer) { answerReferral(dataset.referralAnswer, ctx); return true; }
  if (!dataset.referralAction) return false;
  const referral = ctx.state.referrals.find(item => item.id === dataset.referralId), action = dataset.referralAction;
  if (!referral) return true;
  const reason = ctx.dialog.querySelector('#referral-reason')?.value.trim();
  const destination = action === 'forward' ? readReferralTarget(ctx, 'referral-forward-target') : [];
  if (!destination) return true;
  const [targetType, targetId] = destination;
  const extra = action === 'forward' ? { targetType, targetId, reason: ctx.dialog.querySelector('#referral-forward-note').value.trim() || ctx.t('Forwarded') } : action === 'external-answer' ? { text: ctx.dialog.querySelector('#referral-external-answer').value } : action === 'link-note' ? { noteId: ctx.dialog.querySelector('#referral-link-note').value } : {};
  // Accepting keeps the referral open on screen, so the recipient can answer it at once.
  // SIM13 4A7: consultation requests are not called referrals in the feedback.
  const message = consultation(referral) && consultationMessages[action] || messages[action];
  ctx.saveChange(`referrals/${encodeURIComponent(referral.id)}/${action}`, { expectedVersion: referral.version, ...(['decline', 'cancel'].includes(action) && reason ? { reason } : {}), ...extra }, message, { errorId: 'referral-error', ...(action === 'accept' ? { afterSave: () => showReferral(referral.id, ctx) } : {}) });
  return true;
}
export function handleReferralSubmit(event, ctx) {
  if (event.target.id !== 'referral-form') return false;
  event.preventDefault();
  if (!event.target.reportValidity()) return true;
  const value = id => ctx.dialog.querySelector(id).value;
  const target = readReferralTarget(ctx, 'referral-target');
  if (!target) return true;
  const [targetType, targetId] = target;
  const extra = readConsultationFields(ctx.state, ctx.dialog);
  const procedure = value('#referral-procedure').trim(), riskFactors = [...ctx.dialog.querySelectorAll('[name="referral-risk"]:checked')].map(item => item.value);
  const queue = targetType === 'outpatient' ? { ...(procedure ? { procedure } : {}), ...(riskFactors.length ? { riskFactors } : {}) } : {};
  const consultantId = serviceConsultants(targetType, targetId).length ? value('#referral-consultant') : '';
  ctx.saveChange('referrals', { patientId: ctx.state.patientId, encounterId: value('#referral-encounter'), targetType, targetId, ...(consultantId ? { consultantId } : {}), priority: value('#referral-priority'), question: value('#referral-question'), ...(Object.keys(extra).length ? { fields: extra } : {}), ...queue }, consultation({ targetType }) ? 'Consultation request sent.' : 'Referral sent.', { errorId: 'referral-error' });
  return true;
}
