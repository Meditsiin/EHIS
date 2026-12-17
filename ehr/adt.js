import { t, recordText } from './i18n.js';
import { activeEncounter, getDemoNow, tallinnDate, isCurrentMedication, isInfusion, infusionState, kinRelations, homeListReview } from './model.js';
import { departments, hospitals, clinics, getWardBeds, emergencyAreas } from './wards.js';
import { staff, isAdmin } from './care-teams.js';
import { allows, fieldAccessLevel } from './permissions.js';
import { addButton, inputValue, h, r, field, select, searchableSelect, footer, errorBox, showError } from './views.js';
import { patientPicker, selectRegisteredPatient } from './patient-search.js';
import { addressInput } from './address-search.js';
import { staffPicker } from './staff-search.js';
import { isCritical, isAcknowledged, releasedStatuses } from './lab-results.js';
import { patientOrders } from './orders.js';
import { serviceField } from './bed-capacity-view.js';
import { isolationWarning, bedField, refreshBedField } from './beds.js';
import { deviceType } from './nursing.js';
import { caseDetail, taskNeedsOutcome } from './patient-case.js';

// Registration and ADT (admission, discharge, transfer), shared by the browser and the API.
export const encounterTypes = ['Inpatient', 'Outpatient', 'Emergency'];
export const encounterLabels = { Inpatient: 'Hospital admission', Outpatient: 'Outpatient visit', Emergency: 'Emergency visit' };
export const dischargeDestinations = ['Home', 'Other hospital', 'Inpatient rehabilitation', 'Nursing care', 'At own request', 'Deceased'];
// Destinations that hand the patient over to another institution: the discharge names the receiving institution and unit.
export const receivingDestinations = ['Other hospital', 'Inpatient rehabilitation', 'Nursing care'];
// The location of a patient without an active admission or visit.
export const notInCare = { setting: 'Not in care' };
export const canRegister = user => allows(user, 'register');
export const canAdmit = user => allows(user, 'admit');
// Doctors discharge; a nurse records the departure of an inpatient once a doctor has signed the discharge summary (SIM12 5N7).
export const canRecordDischarge = (user, record, encounter) => Boolean(encounter) && (canAdmit(user) || (canRegister(user) && encounter.type === 'Inpatient' && encounter.status === 'Active' && (record.dischargeDocuments || []).some(item => item.kind === 'epicrisis' && item.encounterId === encounter.id && item.status === 'Signed')));
export const hasRecordedDeath = record => record.encounters.some(item => item.status === 'Completed' && item.dischargeDestination === 'Deceased');

// Errors carry an HTTP status, so the API returns them as they are.
const fail = (status, message, details) => { throw Object.assign(new Error(message), { status, details }); };

// Estonian personal identification code: GYYMMDDSSSC. G gives century and sex, C is the mod-11 check digit.
export function parsePersonalCode(code) {
  if (typeof code !== 'string' || !/^[1-8]\d{10}$/.test(code)) return null;
  const digits = [...code].map(Number);
  const sum = weights => weights.reduce((total, weight, index) => total + weight * digits[index], 0) % 11;
  let check = sum([1, 2, 3, 4, 5, 6, 7, 8, 9, 1]);
  if (check === 10) check = sum([3, 4, 5, 6, 7, 8, 9, 1, 2, 3]) % 10;
  if (check !== digits[10]) return null;
  const dob = `${1800 + Math.floor((digits[0] - 1) / 2) * 100 + Number(code.slice(1, 3))}-${code.slice(3, 5)}-${code.slice(5, 7)}`;
  const parsed = new Date(dob + 'T00:00:00Z');
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dob || dob > tallinnDate(getDemoNow())) return null;
  return { dob, sex: digits[0] % 2 ? 'Male' : 'Female' };
}
export function ageOn(dob, on = tallinnDate(getDemoNow())) {
  const [year, month, day] = dob.split('-').map(Number), [y, m, d] = on.split('-').map(Number);
  return y - year - (m < month || (m === month && d < day) ? 1 : 0);
}
// A foreign patient without an Estonian code: identity document, issuing country, nationality, birth date and sex.
// The document number stands in the personal code's place (as TEMP- codes do), so wristbands and search keep working.
export const identityDocumentTypes = ['Passport', 'Identity card', 'Residence permit'];
export function foreignIdentity(body) {
  if (!identityDocumentTypes.includes(body.documentType)) fail(400, 'Choose the identity document type.');
  const number = typeof body.documentNumber === 'string' ? body.documentNumber.trim().toUpperCase() : '';
  if (!/^[A-Z0-9-]{3,20}$/.test(number)) fail(400, 'Enter a document number of 3 to 20 letters and digits.');
  const country = value => typeof value === 'string' && /^[A-Za-z]{2}$/.test(value.trim()) ? value.trim().toUpperCase() : fail(400, 'Enter the country as a two-letter code, for example FI.');
  const dob = body.dob;
  if (typeof dob !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob + 'T00:00:00Z')) || new Date(dob + 'T00:00:00Z').toISOString().slice(0, 10) !== dob || dob > tallinnDate(getDemoNow())) fail(400, 'Enter a valid date of birth.');
  if (!['Female', 'Male'].includes(body.sex)) fail(400, 'Choose the sex.');
  return { personalCode: number, identityDocument: { type: body.documentType, number, country: country(body.country) }, nationality: body.nationality == null || body.nationality === '' ? null : country(body.nationality), dob, sex: body.sex, age: ageOn(dob) };
}
export const initialsOf = name =>name.split(/\s+/).filter(Boolean).map(part => part[0].toUpperCase()).filter((_, index, all) => index === 0 || index === all.length - 1).join('');

export { activeEncounter };
// Older demo rows without an encounter belong to the seeded current visit; null is explicitly unlinked.
// An admission from the emergency department continues that ED visit: the admission's views include the visit's rows
// (results, observations, doses, lines), so the ward sees what happened before the patient arrived.
const continuedVisit = new Map();
export function linkEncounters(records) {
  continuedVisit.clear();
  for (const record of records) for (const visit of record.emergency || []) if (visit.transfer?.admissionId && !visit.transfer.cancelledAt) continuedVisit.set(visit.transfer.admissionId, visit.encounterId);
}
export const encounterRows = (items, encounterId = 'all') => {
  if (encounterId === 'all') return items;
  const ids = [encounterId, continuedVisit.get(encounterId)].filter(Boolean);
  return items.filter(item => ids.includes(item.encounterId === undefined ? 'current' : item.encounterId));
};
// The same stay as encounterRows sees it, read from one record (the API does not call linkEncounters): the admission and the ED visit it continued.
export const stayEncounterIds = (record, encounterId) => [encounterId, ...(record.emergency || []).filter(visit => visit.transfer?.admissionId === encounterId && !visit.transfer.cancelledAt).map(visit => visit.encounterId)];
export function encounterObservationRecord(record, encounterId) {
  if (encounterId === 'all') return record;
  const encounter = record.encounters.find(item => item.id === encounterId);
  return { ...record, patient: { ...record.patient, admission: encounter?.start || record.patient.admission }, vitals: encounterRows(record.vitals || [], encounterId) };
}
// The encounter a chart opens on: the active admission (its linked ED visit rows included), else another active one, else the seeded current visit, else all.
export const chartEncounterId = record => (activeEncounter(record, 'Inpatient') || activeEncounter(record))?.id ?? (record.encounters.some(item => item.id === 'current') ? 'current' : 'all');

// Compare visits of the same type. From the oldest visit, show it alongside the next one.
export function comparisonEncounters(record, encounterId) {
  const visits = record.encounters.filter(item => ['Active', 'Completed'].includes(item.status))
    .toSorted((a, b) => Date.parse(b.start) - Date.parse(a.start));
  const selected = encounterId === 'all' ? activeEncounter(record) || visits[0] : visits.find(item => item.id === encounterId);
  if (!selected) return null;
  const sameType = visits.filter(item => item.type === selected.type);
  const index = Math.min(sameType.indexOf(selected), sameType.length - 2);
  return index < 0 ? null : { current: sameType[index], previous: sameType[index + 1] };
}

// Validates a new encounter and returns it with the patient's new location. The caller saves both.
// input: { type, reason, responsibleUserId, ward + optional bed (Inpatient) | clinic + room (Outpatient) | optional bay (Emergency) }.
// Emergency and resource-based dialysis visits may open before a doctor is assigned.
export function openEncounter(record, input, { id, time, records, bedStatuses = {}, people = staff, appointment }) {
  if (!encounterTypes.includes(input?.type)) fail(400, 'Choose an encounter type.');
  if (hasRecordedDeath(record)) fail(409, 'Death is recorded. To correct it, reverse the discharge in Encounter history.');
  if (activeEncounter(record, input.type)) fail(409, input.type === 'Inpatient' ? 'This patient is already admitted. Discharge the current admission first.' : 'This patient already has an active visit of this type.');
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!reason || reason.length > 200 || /[\u0000-\u001f\u007f]/.test(reason)) fail(400, 'Enter a reason of 1 to 200 characters.');
  const responsible = people.find(person => person.id === input.responsibleUserId);
  const dialysisAppointment = input.type === 'Outpatient' && appointment?.patientId === record.patient.id && appointment.clinic === 'Dialysis' && input.clinic === appointment.clinic && input.room === appointment.room;
  // SIM14 0A1: a midwife-led clinic visit (antenatal care) opens under the midwife who holds the appointment.
  const midwifeVisit = input.type === 'Outpatient' && appointment?.patientId === record.patient.id && appointment.userId === input.responsibleUserId && responsible?.roles?.includes('midwife');
  if (!canAdmit(responsible) && !midwifeVisit && !(input.responsibleUserId == null && (input.type === 'Emergency' || dialysisAppointment && appointment.userId == null))) fail(400, 'Choose a doctor or resident as the responsible clinician.');
  let location, place;
  if (input.type === 'Inpatient') {
    const department = departments.find(item => item.wards.some(ward => ward.label === input.ward));
    const ward = department?.wards.find(item => item.label === input.ward);
    if (!ward) fail(400, 'Choose a known ward.');
    // Same bed rules as a location change: only a free bed that is ready for a patient.
    const number = input.bed == null || input.bed === '' ? null : input.bed;
    if (number !== null) {
      const bed = typeof number === 'string' && getWardBeds(ward.id, records, bedStatuses).find(item => item.label === `Bed ${number}`);
      if (!bed) fail(400, 'Choose a bed in this ward.');
      if (bed.patient) fail(409, 'This bed is occupied by another patient.');
      if (bed.status !== 'Available') fail(409, 'This bed is not ready for a patient.');
    }
    location = { setting: 'Inpatient', ward: ward.label, bed: number };
    place = `${department.label} · ${ward.label}`;
  } else if (input.type === 'Outpatient') {
    const clinic = clinics.find(item => item.label === input.clinic);
    if (!clinic?.rooms.includes(input.room) && !dialysisAppointment) fail(400, 'Choose a known consultation room.');
    location = { setting: 'Outpatient', clinic: clinic.label, room: input.room };
    place = `${clinic.label} · ${input.room}`;
  } else {
    // Emergency patients start in the waiting room (bay null) unless a free bay is chosen; the caller checks occupancy.
    if (input.bay != null && !emergencyAreas.some(area => area.bays.includes(input.bay))) fail(400, 'Choose a known treatment bay.');
    location = { setting: 'Emergency', ward: 'Emergency department', bay: input.bay ?? null };
    place = 'Emergency department';
  }
  const encounter = { id, patientId: record.patient.id, label: encounterLabels[input.type], type: input.type, status: 'Active', start: time, end: null, reason, location: place, responsibleUserId: responsible?.id ?? null, responsible: responsible?.name ?? null, dischargeDestination: null };
  return { encounter, location };
}

// Current prescriptions, running infusions and (W8) an inpatient stay without a signed discharge summary;
// discharge asks for confirmation while any remain.
export function dischargeWarnings(record, encounterId = activeEncounter(record, 'Inpatient')?.id) {
  const encounter = record.encounters.find(item => item.id === encounterId);
  const unsigned = encounter?.type === 'Inpatient' && !(record.dischargeDocuments || []).some(item => item.kind === 'epicrisis' && item.encounterId === encounterId && item.status === 'Signed');
  // Medicines carry on while another stay stays open, e.g. a clinic visit finished during an admission.
  const continuing = encounter?.type === 'Outpatient' && record.encounters.some(item => item.status === 'Active' && item.id !== encounterId);
  return [...(continuing ? [] : record.medications).filter(isCurrentMedication).map(item => ({ kind: isInfusion(item) && infusionState(record, item).running ? 'infusion' : 'prescription', name: item.name })), ...(unsigned ? [{ kind: 'summary', name: encounter.label }] : [])];
}

// ---- Browser: registration, admission and discharge dialogs ----
// installAdt receives the app helpers once; the render hooks below return HTML for app.js to place.
let app = null;
const record = () => app.records().find(item => item.patient.id === app.state.patientId);
const doctors = () => staff.filter(canAdmit);
const input = (id, label, attributes = '') => `<input id="${id}" aria-label="${h(t(label))}" autocomplete="off" ${attributes}/>`;

export function patientActions() {
  if (app?.state.role !== 'clinician' || !canRegister(app.state.currentUser)) return '';
  return addButton('Register patient', 'data-adt="register"');
}
export function encounterHistoryAction() {
  const current = record();
  if (!current || app.state.role !== 'clinician') return '';
  // Registration revisions use the patient id; care-team changes share it on seeded records, so only registered ones add it.
  const historyIds = [...(current.patient.registeredAt ? [current.patient.id] : []), ...(current.patient.mergedFrom || []), ...current.encounters.map(item => item.id), `${current.patient.id}-location`, ...(current.careTransitions || []).map(item => item.id)].join(' ');
  return `<button class="secondary-button" data-history="${h(historyIds)}">${h(t('Encounter history'))}</button>`;
}
// group: 'header' (the next step, in view) with 'more' (occasional, in the chart's More menu), or 'discharge' and 'transfer' (ending or moving the stay, in its discharge menu).
export function encounterActions(group = 'header') {
  const current = record();
  if (!current || app.state.role !== 'clinician') return '';
  const user = app.state.currentUser, deceased = hasRecordedDeath(current), admitted = activeEncounter(current, 'Inpatient'), emergency = activeEncounter(current, 'Emergency'), visit = activeEncounter(current, 'Outpatient');
  const wardTransfer = admitted && current.emergency?.find(item => item.transfer?.admissionId === admitted.id && !item.transfer.cancelledAt);
  const responsibleId = admitted && (admitted.responsibleUserId ?? doctors().find(person => person.name === current.patient.clinician)?.id);
  const moves = ['doctor', 'resident', 'nurse'].includes(user?.role) && admitted && current.patient.location.bed;
  return ({ transfer: [
    canRegister(user) && admitted && current.patient.location.setting === 'Inpatient' ? `<button class="text-button" data-adt="ward-transfer" data-encounter-id="${h(admitted.id)}">${h(t('Transfer within hospital'))}</button>` : '',
    canAdmit(user) && (admitted || emergency) ? `<button class="text-button" data-adt="provider-transfer" data-encounter-id="${h((admitted || emergency).id)}">${h(t('Transfer to another provider (demo)'))}</button>` : '',
    wardTransfer && canRegister(user) ? `<button class="text-button" data-ed-cancel-transfer="${h(`${current.patient.id}|${wardTransfer.encounterId}`)}">${h(t('Cancel ward transfer'))}</button>` : '',
  ], more: [
    canAdmit(user) && admitted && responsibleId !== user.id && current.patient.location.setting === 'Inpatient' ? `<button class="text-button" data-adt="take-over" data-encounter-id="${h(admitted.id)}">${h(t('Take over responsibility'))}</button>` : '',
    moves && !current.patient.location.away ? `<button class="text-button" data-adt="away">${h(t('Temporary location'))}</button>` : '',
    canAdmit(user) && !deceased && !visit ? `<button class="text-button" data-adt="visit">${app.icon('plus')}${h(t('New outpatient visit'))}</button>` : '',
    // SIM14 0O3: beside an open visit, a separate admission is the occasional choice; Change to inpatient continues the visit.
    canAdmit(user) && !deceased && !admitted && !emergency && visit && visit.label !== 'Day hospital' ? `<button class="text-button" data-adt="admit">${app.icon('plus')}${h(t('Admit as a separate stay'))}</button>` : '',
    ...duplicateActions(current, user),
  ], discharge: [
    canRecordDischarge(user, current, admitted) ? `<button class="text-button" data-adt="discharge" data-encounter-id="${h(admitted.id)}">${h(t('Discharge'))}</button>` : '',
    // An emergency patient is admitted through the visit's departure (W7), which also closes the visit.
    emergency && canRegister(user) ? `<button class="text-button" data-ed-visit="${h(`${current.patient.id}|${emergency.id}`)}">${h(t('Manage visit'))}</button>` : '',
  ], header: [
    // The next step for a patient who is away stays in view.
    moves && current.patient.location.away ? `<button class="secondary-button" data-adt="returned">${h(t('Back on the ward'))}</button>` : '',
    // SIM12 1D25: the ED doctor admits or discharges from the chart, not via the board or an older visit's "Finish visit".
    emergency && canAdmit(user) ? `<button class="primary-button" data-ed-action="depart" data-ed-key="${h(`${current.patient.id}|${emergency.id}`)}">${h(t('ED departure or admission'))}</button>` : '',
    // A visit left open from an earlier day says so, so it is not mistaken for today's stay (SIM12 1D25).
    canAdmit(user) && visit ? `<button class="text-button" data-adt="discharge" data-encounter-id="${h(visit.id)}">${h(tallinnDate(visit.start) < tallinnDate(getDemoNow()) ? t('Finish the visit open since {date}', { date: app.date(visit.start) }) : t('Finish visit'))}</button>` : '',
    deceased && canAdmit(user) ? `<span class="small muted">${h(t('Death is recorded. To correct it, reverse the discharge in Encounter history.'))}</span>` : '',
    (current.patient.unknown || (current.patient.identityDocument && !parsePersonalCode(current.patient.personalCode))) && canRegister(user) ? `<button class="text-button" data-adt="identify">${h(t('Identify patient'))}</button>` : '',
    // A day care visit continues as the inpatient stay instead of a second case beside it.
    canAdmit(user) && !deceased && !admitted && !emergency && visit ? `<button class="primary-button" data-adt="convert" data-encounter-id="${h(visit.id)}" title="${h(t('{label} continues as an inpatient stay in the same case.', { label: recordText(visit.label) }))}">${h(t('Change to inpatient'))}</button>` : '',
    canAdmit(user) && !deceased && !admitted && !emergency && !visit ? addButton('Admit', 'data-adt="admit"') : '',
  ] })[group].join('');
}
// Appointments needing a step from the chart (SIM12 0N3, 0N43, 5O3): today's booking is checked in here, an arrived visit is
// finished here (nurses too; doctors use Finish visit), and a past booking never closed asks for arrival or no-show.
// They head the chart's pending list.
export function appointmentSteps(current, user) {
  if (!allows(user, 'book')) return [];
  const today = tallinnDate(getDemoNow());
  return (app.state.outpatient?.appointments || []).filter(item => item.patientId === current.patient.id && (item.status === 'Booked' ? tallinnDate(item.start) <= today : ['Arrived', 'Called in'].includes(item.status) && !canAdmit(user))).map(item => {
    const label = item.status !== 'Booked' ? 'Finish visit' : tallinnDate(item.start) < today ? 'Arrived or no-show?' : 'Record arrival';
    return { id: item.id, time: item.start, html: `${[item.visitType, item.clinic].filter(Boolean).map(value => h(recordText(value))).join(' · ')} <button class="secondary-button" data-op-show="${h(item.id)}">${h(t(label))}</button>` };
  });
}
// Possible duplicates: anyone who registers marks a record registered here; administrators merge it, clear the mark or correct the identity.
function duplicateActions(current, user) {
  const { patient } = current, mark = patient.possibleDuplicate, admin = isAdmin(user);
  if (!patient.registeredAt) return [];
  const of = mark && app.records().find(item => item.patient.id === mark.of)?.patient;
  return [
    mark ? `<span class="badge amber">${h(t('Possible duplicate of {name}', { name: of?.name || mark.of }))}</span>` : (canRegister(user) || admin) ? `<button class="text-button" data-adt="duplicate">${h(t('Mark as possible duplicate'))}</button>` : '',
    mark && admin ? `<button class="text-button" data-adt="merge-duplicate">${h(t('Merge into {name}', { name: of?.name || mark.of }))}</button><button class="text-button" data-adt="clear-duplicate">${h(t('Not a duplicate'))}</button>` : '',
    admin && !patient.unknown ? `<button class="text-button" data-adt="correct">${app.icon('edit')}${h(t('Correct identity'))}</button>` : '',
  ];
}
const recordLabel = patient => `${patient.name} · ${patient.personalCode}${patient.dob ? ` · ${t('Born {date}', { date: app.date(patient.dob + 'T12:00:00Z', { year: 'numeric' }) })}` : ''}`;
function showDuplicate() {
  const others = app.records().filter(item => item.patient.id !== app.state.patientId && !item.patient.mergedInto).toSorted((a, b) => a.patient.name.localeCompare(b.patient.name));
  app.openDialog('Mark as possible duplicate', `<form id="adt-duplicate-form" class="stack">${app.patientIdentity()}${patientPicker('adt-duplicate-of', 'Duplicate of', others, null)}${field('Reason', input('adt-reason', 'Reason', 'maxlength="300" required'))}<p class="small muted">${h(t('Administrators are notified: the record appears in Administration › Possible duplicates, where an administrator merges it into the correct record.'))}</p>${errorBox()}</form>`, footer('adt-duplicate-form', 'Mark as possible duplicate'), 'Registration');
}
function showMergeDuplicate() {
  const patient = record().patient, target = app.records().find(item => item.patient.id === patient.possibleDuplicate.of)?.patient;
  app.openDialog('Merge records', `<form id="adt-merge-form" class="stack" data-target="${h(target.id)}"><p>${h(t('Merge {source} into {target}? Visits, orders, notes and other entries move to the correct record; the duplicate is no longer listed. Encounter history can reverse the merge.', { source: recordLabel(patient), target: recordLabel(target) }))}</p><p class="small muted">${h(t('Reason'))}: ${h(patient.possibleDuplicate.reason)} · ${h(patient.possibleDuplicate.by)}</p>${errorBox()}</form>`, footer('adt-merge-form', 'Merge'), 'Registration');
}
function showCorrect() {
  app.openDialog('Correct identity', `<form id="adt-correct-form" class="stack">${identityFields()}${field('Reason', input('adt-reason', 'Reason', 'maxlength="300" required'))}${errorBox()}</form>`, footer('adt-correct-form', 'Save identity'), 'Registration');
  const { patient } = record();
  app.dialog.querySelector('#adt-name').value = patient.name;
  app.dialog.querySelector('#adt-code').value = parsePersonalCode(patient.personalCode) ? patient.personalCode : '';
  codeHint();
}

// Shows the birth date and sex a code encodes, or the existing record that already has it.
function codeHint() {
  const code = app.dialog.querySelector('#adt-code').value.trim(), hint = app.dialog.querySelector('#adt-code-hint');
  // Identifying a patient checks the code against every other record; registering, against all of them.
  const self = app.dialog.querySelector('#adt-identify-form, #adt-correct-form') ? app.state.patientId : null;
  const parsed = parsePersonalCode(code), existing = code && app.records().find(item => item.patient.personalCode === code && item.patient.id !== self);
  // An unknown patient's case can be added to the existing record of the identified person.
  const merge = existing && self && app.dialog.querySelector('#adt-identify-form') ?` <button type="button" class="text-button" data-adt-merge="${h(existing.patient.id)}">${app.icon('plus')}${h(t('Add this case to {name}', { name: existing.patient.name }))}</button>` : '';
  // SIM14 2M1, 2N3: a newborn's demo code comes from the mother's birth record, where the newborn record opens (the code is reserved, not a valid personal code).
  const mother = !existing && code.length === 11 && app.records().find(item => (item.specialties || []).some(entry => entry.kind === 'birth' && entry.population?.code === code));
  const registering = hint.closest('#adt-register-form');
  const picker = registering && registration.pickerId;
  const canChoose = existing && picker && registration.eligible().some(item => item.patient.id === existing.patient.id);
  const action = canChoose || (registering && app.state.support) ? 'Choose patient' : 'Open record';
  const existingAction = existing && (!picker || canChoose) ? `<button type="button" class="text-button" data-adt-open="${h(existing.patient.id)}">${h(t(action))}</button>` : '';
  // Keep the live warning separate from save errors and unsaved-change prompts.
  hint.classList.toggle('adt-warning', Boolean(existing || mother || (!parsed && code.length >= 11)));
  hint.innerHTML = existing ? `${h(t('Already registered: {name} ({id})', { name: existing.patient.name, id: existing.patient.id }))} ${existingAction}${merge}`
    : mother ? h(t('This newborn code comes from the birth record of {name}. Open the newborn record from that birth record.', { name: mother.patient.name })) + (picker ? '' : ` <button type="button" class="text-button" data-adt-open="${h(mother.patient.id)}">${h(t('Open record'))}</button>`)
    : !parsed && code.length >= 11 ? h(t('This is not a valid personal identification code.'))
    : registering ? `<dl class="adt-demographics">
        <div><dt>${h(t('Date of birth'))}</dt><dd>${parsed ? h(app.date(parsed.dob + 'T12:00:00Z', { day: '2-digit', month: '2-digit', year: 'numeric' })) : '—'}</dd></div>
        <div><dt>${h(t('Age'))}</dt><dd>${parsed ? ageOn(parsed.dob) : '—'}</dd></div>
        <div><dt>${h(t('Sex'))}</dt><dd>${parsed ? r(parsed.sex) : '—'}</dd></div></dl>`
    : parsed ? h(t('Born {date} · {sex}', { date: app.date(parsed.dob + 'T12:00:00Z', { day: 'numeric', month: 'long', year: 'numeric' }), sex: recordText(parsed.sex) })) : '';
  return { code, parsed, existing };
}
const identityFields = () => `${field('Name', input('adt-name', 'Name', 'maxlength="80" required'))}${field('Personal identification code', input('adt-code', 'Personal identification code', 'inputmode="numeric" maxlength="11" required'))}<p class="small muted" id="adt-code-hint" aria-live="polite"></p>`;

// The caller supplies its own eligibility rules. Keep the parent in dialog history
// until the entire registration (including a document or temporary identity) succeeds.
let registration;
export function showRegister({ pickerId = null, eligible = app.records, afterSave = null } = {}) {
  registration = { pickerId, eligible, afterSave };
  registrationCard('register');
}
const requiredField = (label, control) => `<label class="field"><span>${h(t(label))} <span class="adt-required" aria-hidden="true">*</span></span>${control}</label>`;
const requiredInput = (id, label, attributes) => requiredField(label, input(id, label, attributes + ' required'));
const sexField = () => requiredField('Sex', select('adt-sex', 'Sex', [['', h(t('Choose'))], ['Male', r('Male')], ['Female', r('Female')]], '', 'required'));
function registrationIdentity(mode) {
  if (mode === 'unknown') return `<p class="small muted">${h(t('Registers a temporary identity. Identify the patient later on the same record.'))}</p>
    <div class="field-grid">${sexField()}${requiredInput('adt-age', 'Estimated age', 'type="number" min="0" max="120" step="1"')}</div>`;
  const name = requiredInput('adt-name', 'First and last name', 'maxlength="80"');
  if (mode === 'foreign') return `${name}<div class="field-grid">
    ${requiredField('Identity document', select('adt-doc-type', 'Identity document', identityDocumentTypes.map(item => [item, r(item)]), 'Passport', 'required'))}
    ${requiredInput('adt-doc-number', 'Document number', 'maxlength="20"')}
    ${requiredInput('adt-country', 'Issuing country', 'maxlength="2" placeholder="FI"')}
    ${field('Nationality', input('adt-nationality', 'Nationality', 'maxlength="2" placeholder="FI"'))}
    ${requiredInput('adt-dob', 'Date of birth', 'type="date"')}${sexField()}</div>`;
  return `<div class="field-grid">${name}${requiredInput('adt-code', 'Personal identification code', 'inputmode="numeric" maxlength="11" aria-describedby="adt-code-hint"')}</div>
    <div id="adt-code-hint" role="status" aria-live="polite"></div>`;
}
function registrationContacts() {
  const canWrite = key => fieldAccessLevel(app.state.currentUser, 'contact.' + key) === 'write';
  const fields = [
    canWrite('phone') && field('Phone', input('adt-phone', 'Phone', 'type="tel" maxlength="24"')),
    canWrite('email') && field('Email', input('adt-email', 'Email', 'type="email" maxlength="120"')),
    canWrite('address') && field('Home address', addressInput('adt-address', 'Home address')),
  ].filter(Boolean);
  const contacts = fields.length ? `<section><h3>${app.icon('location')}${h(t('Contact details'))}</h3><div class="field-grid">${fields.join('')}</div></section>` : '';
  if (app.state.support || !canWrite('nextOfKin')) return contacts;
  return contacts + `<details class="adt-kin"><summary>${app.icon('people')}${h(t('Contact person'))} <span class="small muted">${h(t('Optional'))}</span>${app.icon('chevronDown')}</summary>
    <div class="field-grid">${field('Name', input('adt-kin-name', 'Next of kin name', 'maxlength="80"'))}
    ${field('Relationship to patient', select('adt-kin-relation', 'Relationship to patient', [['', h(t('Choose'))], ...kinRelations.map(item => [item, r(item)])], ''))}
    ${field('Phone', input('adt-kin-phone', 'Next of kin phone', 'type="tel" maxlength="24"'))}</div></details>`;
}
function registrationCard(mode) {
  const title = { register: 'Register patient', foreign: 'Foreign patient', unknown: 'Unknown patient' }[mode];
  const id = 'adt-' + mode + '-form';
  const alternatives = mode === 'register' ? `<div class="adt-alternatives">
    <button type="button" class="text-button" data-adt="foreign">${h(t('Foreign patient'))}</button>
    <button type="button" class="text-button" data-adt="unknown">${h(t('Unknown patient'))}</button></div>` : '';
  const previous = mode === 'foreign' && app.dialog.querySelector('#adt-register-form');
  app.openDialog(title, `<form id="${id}" class="adt-registration">
    <section><h3>${app.icon('idCard')}${h(t('Personal details'))}<span class="adt-key small muted"><span class="adt-required">*</span> ${h(t('Required'))}</span></h3>
      ${registrationIdentity(mode)}</section>
    ${mode === 'unknown' ? '' : registrationContacts()}${errorBox()}</form>`, alternatives + footer(id, 'Register'));
  if (previous) {
    for (const control of previous.querySelectorAll('input, select')) {
      const field = app.dialog.querySelector('#' + control.id);
      if (field) field.value = control.value;
    }
    if (previous.querySelector('.adt-kin')?.open) app.dialog.querySelector('.adt-kin').open = true;
  }
  if (mode === 'register') codeHint();
  app.dialog.querySelector('#adt-name, #adt-sex').focus({ preventScroll: true });
}
function showIdentify() {
  app.openDialog('Identify patient', `<form id="adt-identify-form" class="stack">${app.patientIdentity()}${identityFields()}${errorBox()}</form>`, footer('adt-identify-form', 'Save identity'), 'Registration');
}
// Transfer within the hospital: another ward or bed of the same admission, and (doctors and residents) another responsible doctor.
function showWardTransfer(id) {
  const current = record(), place = current.patient.location, user = app.state.currentUser;
  const wards = departments.filter(item => !item.emergency).flatMap(item => item.wards.map(ward => [ward.label, r(ward.label)]));
  const planned = app.state.bedPlans?.find(plan => plan.patientId === current.patient.id && plan.encounterId === id)?.transfer;
  const destination = planned?.from === place.ward ? planned.ward : place.ward;
  const warning = isolationWarning(current.patient.id);
  const named = doctors().filter(person => person.name === current.patient.clinician);
  const responsible = activeEncounter(current, 'Inpatient')?.responsibleUserId || (named.length === 1 ? named[0].id : '');
  app.openDialog('Transfer within hospital', `<form id="adt-transfer-form" class="stack" data-encounter="${h(id)}" data-responsible="${h(responsible)}" data-previous-ward="${h(place.ward)}" data-previous-bed="${h(place.bed ?? '')}">${app.patientIdentity()}${warning ? `<p class="feedback error" role="alert">${h(warning)}</p>` : ''}<div class="field-grid">${field('Ward', searchableSelect('adt-ward', 'Ward', wards, destination))}${bedField('adt-bed', destination, current, destination === place.ward ? place.bed : null)}</div>${app.timeField('adt-moved-at', 'Transfer time', getDemoNow())}${serviceField(destination, current, canAdmit(user))}${canAdmit(user) ? staffPicker('adt-responsible', 'Responsible clinician', doctors(), responsible) : ''}${staffPicker('adt-nurse', 'Receiving nurse', staff.filter(person => person.role === 'nurse'), '')}<p class="small muted">${h(t('The responsible clinician and receiving nurse join the patient’s care team, so they see the patient in My patients. For a short trip to a procedure or test, use Temporary location instead.'))}</p>${field('Reason', input('adt-reason', 'Reason', 'maxlength="200" required'))}${errorBox()}</form>`, footer('adt-transfer-form', 'Transfer'), 'Admission');
}
// Takes over the current admission as its responsible doctor: the same transfer route, without moving the patient.
function takeOver(id) {
  const place = record().patient.location;
  app.saveChange(`patients/${encodeURIComponent(app.state.patientId)}/encounters/${encodeURIComponent(id)}/transfer`, { ward: place.ward, bed: place.bed ?? null, responsibleUserId: app.state.currentUser.id, reason: 'Took over responsibility' }, 'You are now the responsible doctor.');
}
const temporaryPlaces = ['Examination room', 'Procedure room', 'Radiology', 'Operating theatre', 'Endoscopy', 'Dialysis unit'];
function showAway() {
  app.openDialog('Temporary location', `<form id="adt-away-form" class="stack">${app.patientIdentity()}${field('Temporary location', `<input id="adt-away" data-suggestions="adt-away-places" maxlength="80" required/><datalist id="adt-away-places">${temporaryPlaces.map(place => `<option value="${h(t(place))}"></option>`).join('')}</datalist>`)}${app.timeField('adt-moved-at', 'Time left the ward', getDemoNow())}<p class="small muted">${h(t('For a procedure or test off the ward: the ward bed stays the patient’s until they are back. To move the patient to another ward or bed, use Transfer within hospital.'))}</p>${errorBox()}</form>`, footer('adt-away-form', 'Save'), 'Admission');
}
function showProviderTransfer(id) {
  // From an emergency visit the patient has no ward yet: start from the first ward.
  const encounter = record().encounters.find(item => item.id === id), ward = record().patient.location.ward || departments.find(item => !item.emergency).wards[0].label;
  const provider = hospitals.find(item => item.id === (encounter.providerId || 'central'));
  app.openDialog('Transfer to another provider (demo)', `<form id="adt-provider-form" class="stack" data-encounter="${h(id)}">${app.patientIdentity()}<p>${h(t('Legal service provider'))}: ${h(recordText(provider.label))} · ${h(provider.providerCode)}</p>${field('Receiving provider', searchableSelect('adt-provider', 'Receiving provider', [['', h(t('Choose'))], ...hospitals.filter(item => item.id !== provider.id).map(item => [item.id, h(`${recordText(item.label)} · ${item.providerCode}`)])], '', 'required'))}${field('Ward', searchableSelect('adt-ward', 'Ward', departments.filter(item => !item.emergency).flatMap(item => item.wards.map(ward => [ward.label, r(ward.label)])), ward))}${bedField('adt-bed', ward, record())}${serviceField(ward)}${field('Reason', '<textarea id="adt-reason" maxlength="300" required></textarea>')}${staffPicker('adt-responsible', 'Responsible clinician', doctors(), app.state.currentUser.id, { required: true })}<p class="small muted">${h(t('The receiving case is linked to this stay. The receiving provider bills the transfer day; earlier services stay with their original provider.'))}</p>${errorBox()}</form>`, footer('adt-provider-form', 'Transfer'), 'Admission');
}
// visit: an active day care or outpatient case that continues as an inpatient stay (same case, with a reason).
function showAdmit(visit = null) {
  const user = app.state.currentUser, allWards = departments.flatMap(item => item.wards);
  // A newborn's first admission defaults to the NICU from the time of birth (within the 24 hours an admission can be dated back);
  // the ward stays a choice, e.g. the postnatal ward for rooming in with the mother.
  const born = !visit && !record().encounters.some(item => item.type === 'Inpatient') && (record().specialties || []).find(item => item.kind === 'newborn')?.birth?.birthTime;
  const start = born && Date.parse(getDemoNow()) - Date.parse(born) < 86400000 ? born : null;
  const reservation = born && app.state.bedBookings?.find(item => item.patientId === record().patient.id && item.newborn && item.status === 'Booked' && item.to > tallinnDate(getDemoNow()));
  const wardLabel = reservation?.ward || (born && allWards.find(ward => ward.id === 'nicu')?.label) || allWards.find(ward => ward.id === app.state.wardId)?.label || departments[0].wards[0].label;
  const wards = departments.filter(department => !department.emergency).map(department => `<optgroup label="${h(recordText(department.label))}">${department.wards.map(ward => `<option value="${h(ward.label)}" ${ward.label === wardLabel ? 'selected' : ''}>${r(ward.label)}</option>`).join('')}</optgroup>`).join('');
  app.openDialog(visit ? 'Change to inpatient' : 'Admit patient', `<form id="${visit ? 'adt-convert-form' : 'adt-admit-form'}" class="stack" data-encounter="${h(visit?.id || '')}">${app.patientIdentity()}${visit ? `<p class="small muted">${h(t('{label} continues as an inpatient stay in the same case.', { label: recordText(visit.label) }))}</p>` : ''}<div class="field-grid">${field('Ward', `<span class="select-wrap"><select data-searchable id="adt-ward" aria-label="${h(t('Ward'))}">${wards}</select></span>`)}${bedField('adt-bed', wardLabel, record(), reservation?.bed)}</div>${serviceField(wardLabel, null, true, reservation?.departmentId)}${start ? app.timeField('adt-start', 'Admission time', start) : ''}${visit ? field('Reason for the change', input('adt-reason', 'Reason for the change', 'maxlength="200" required')) : field('Reason for admission', input('adt-reason', 'Reason for admission', 'maxlength="200" required'))}${staffPicker('adt-responsible', 'Responsible clinician', doctors(), canAdmit(user) ? user.id : doctors()[0].id, { required: true })}${errorBox()}</form>`, footer(visit ? 'adt-convert-form' : 'adt-admit-form', visit ? 'Change to inpatient' : 'Admit'), 'Admission');
}
// An outpatient visit opened directly, also for an admitted patient seen in a clinic. then: runs once the visit is started (the note composer reopens).
let visitStarted = null;
export function showVisit(then = null) {
  visitStarted = then;
  const user = app.state.currentUser;
  const rooms = clinics.map(clinic => `<optgroup label="${h(recordText(clinic.label))}">${clinic.rooms.map(room => `<option value="${h(`${clinic.label}|${room}`)}">${r(room)}</option>`).join('')}</optgroup>`).join('');
  app.openDialog('New outpatient visit', `<form id="adt-visit-form" class="stack">${app.patientIdentity()}${field('Consultation room', `<span class="select-wrap"><select data-searchable id="adt-room" aria-label="${h(t('Consultation room'))}">${rooms}</select></span>`)}${field('Reason for visit', input('adt-reason', 'Reason for visit', 'maxlength="200" required'))}${staffPicker('adt-responsible', 'Responsible clinician', doctors(), canAdmit(user) ? user.id : doctors()[0].id, { required: true })}${errorBox()}</form>`, footer('adt-visit-form', 'Start visit'), 'Outpatient visit');
}
// Open tasks a discharge may close: not the ones a care transition keeps for after discharge (a pending result, a barrier).
export const dischargeClosesTask = (task, record) => task.status === 'open' && task.patientId === record.patient.id && !(record.careTransitions || []).some(row => row.taskId === task.id && row.status === 'Active');
// Open work a discharge leaves behind, as non-blocking warnings: unacknowledged results (critical first), open tasks,
// orders without a result, and (for information) booked appointments and orders scheduled after today.
export function dischargeOpenItems(current, state, now = getDemoNow()) {
  const id = current.patient.id, mine = rows => (rows || []).filter(row => row.patientId === id);
  const results = [...mine(state.labResults).map(row => ({ row, sourceType: 'lab', critical: isCritical(row) })), ...mine(state.imagingReports).map(row => ({ row, sourceType: 'imaging', critical: Boolean(row.critical) }))]
    .filter(({ row, sourceType }) => releasedStatuses.includes(row.status) && !isAcknowledged({ sourceType, sourceId: row.id, version: row.version }, state.acknowledgements || [])).toSorted((a, b) => b.critical - a.critical);
  const orders = patientOrders(id, { records: [current], orders: mine(state.orders), staffUpdates: state.staffUpdates || [], imagingOrders: mine(state.imagingOrders), appointments: mine(state.outpatient?.appointments) }).filter(item => item.open), later = item => item.kind === 'appointment' || Date.parse(item.time) > Date.parse(now);
  return [
    ...results.map(({ row, critical, sourceType }) => ({ critical, acknowledge: `${sourceType}|${row.id}`, text: t(critical ? 'Critical result not acknowledged: {name}' : 'Result not acknowledged: {name}', { name: recordText(row.label || row.title || '') }) })),
    ...mine(state.tasks).filter(task => task.status === 'open').map(task => ({ taskId: task.id, text: t('Open task: {name}', { name: recordText(task.label) }) })),
    // Belongings kept in a safe go back to the patient, or with them to the receiving unit (SIM12 5N6; Patient details › Belongings).
    ...caseDetail(current.patient, 'belongings').filter(item => item.status === 'Stored' && item.place !== 'With the patient').map(item => ({ text: t('Belongings stored: {item} ({place}). Return them and mark them returned in Patient details.', { item: item.item, place: t(item.place) }) })),
    // Lines and devices still registered: removed before leaving, or going home with the patient (e.g. a dialysis catheter).
    ...mine(state.nursing?.entries).filter(item => item.kind === 'device' && !item.removedAt && item.status !== 'Entered in error').map(item => ({ deviceId: item.id, text: t('Device still in place: {device} ({site}). Record its removal or confirm the patient goes home with it.', { device: t(deviceType(item.typeId)?.label || item.typeId), site: item.site }) })),
    // SIM14 5N2: a sample that never reached the laboratory is cancelled from its order; a kept order's result goes to the orderer.
    ...orders.filter(item => ['laboratory', 'imaging'].includes(item.kind) && !later(item)).map(item => ({ order: `${item.kind}|${item.id}`, text: t('Ordered, no result yet: {name}. Cancel the order if it is no longer needed; a kept order’s result goes to the orderer.', { name: recordText(item.label) }) })),
    ...orders.filter(item => ['laboratory', 'imaging', 'appointment'].includes(item.kind) && later(item)).map(item => ({ info: true, text: t('Booked after discharge: {name} · {time}', { name: recordText(item.label), time: app?.stamp ? app.stamp(item.time) : item.time }) })),
  ];
}
// SIM14 4O12-4O14, 5N1: each prescription and task is ended or kept on its own; a high-priority request is not cancelled by default.
const checklist = (title, rows, attribute, line) => rows.length ? `<fieldset class="stack"><legend>${h(t(title, { count: rows.length }))}</legend>${rows.map(row => { const [text, checked, note] = line(row); return `<label class="check-row"><input type="checkbox" ${attribute}="${h(row.id)}" ${checked ? 'checked' : ''}/> <span>${h(text)}${note ? ` <span class="small muted">${h(note)}</span>` : ''}</span></label>`; }).join('')}</fieldset>` : '';
// Suggestions only: transport and escort stay free text for anything else.
const departureTransports = ['Own transport', 'Taxi', 'Social transport', 'Ambulance', 'Patient transport (sitting)', 'Patient transport (stretcher)'];
const departureEscorts = ['None', 'Spouse', 'Parent', 'Family member', 'Carer', 'Nurse'];
function showDischarge(encounterId) {
  const current = record(), encounter = current.encounters.find(item => item.id === encounterId), warnings = dischargeWarnings(current, encounterId);
  const visit = encounter.type === 'Outpatient', inpatient = encounter.type === 'Inpatient', now = getDemoNow(), open = inpatient ? dischargeOpenItems(current, app.state, now) : [];
  // The discharge time starts at the planned discharge once it has passed, else now.
  const planned = inpatient && (app.state.bedPlans || []).find(item => item.patientId === current.patient.id && item.encounterId === encounterId)?.plannedDischarge;
  const at = planned && Date.parse(planned) <= Date.parse(now) && Date.parse(planned) >= Date.parse(encounter.start) ? planned : '';
  // The home medication list becomes the patient's medicine list, so unsettled differences from the hospital prescriptions come first.
  const homeOpen = inpatient && encounter.status === 'Active' ? homeListReview(current, encounter).filter(row => row.kind !== 'new').length : 0;
  // Medicines the dialysis unit (or another provider) gives continue there as its own prescriptions, not as home medicines.
  const elsewhere = inpatient ? (current.homeMedications || []).filter(item => item.status === 'Taking' && item.givenElsewhere) : [];
  const elsewhereItem = elsewhere.length ? `<li>${h(t('Given by a care provider after discharge: {list}. Prescribe them at that visit (e.g. the dialysis session) so the unit can give and record them.', { list: elsewhere.map(item => `${recordText(item.name)} ${recordText(item.dose)}`).join(', ') }))}</li>` : '';
  const homeItem = homeOpen ? `<li><strong>${h(t('Home medication list: {count} differences from the hospital prescriptions', { count: homeOpen }))}</strong> <button type="button" class="secondary-button" data-adt-home-review="${h(encounter.id)}">${h(t('Fix the home medication list'))}</button></li>` : '';
  const orders = canAdmit(app.state.currentUser) ? app.openOrdersOf(current.patient.id) : [];
  const deathReview = orders.length ? `<div id="adt-death-review" class="reversal-preview" hidden><div class="eyebrow">${h(t('Review the open orders before recording the death.'))}</div><ul>${orders.map(item => `<li>${r(item.label)}</li>`).join('')}</ul><label class="check-row"><input type="checkbox" id="adt-death-confirm" disabled required/> ${h(t('I have reviewed these and want to discharge the patient.'))}</label></div>` : '';
  // Hospital prescriptions end with the stay unless the doctor unticks them; the receiving unit prescribes again.
  const medicines = inpatient ? current.medications.filter(isCurrentMedication) : [];
  const tasks = inpatient ? (app.state.tasks || []).filter(task => dischargeClosesTask(task, current)) : [];
  const review = warnings.length || open.length || homeOpen || elsewhere.length ? `<div class="reversal-preview"><div class="eyebrow">${h(t('Review before discharge'))}</div><ul>${homeItem}${elsewhereItem}${warnings.filter(item => item.kind !== 'prescription').map(item => `<li>${h(t(item.kind === 'summary' ? 'No signed discharge summary for this stay.' : 'Running infusion: {medicine}', { medicine: recordText(item.name) }))}</li>`).join('')}${warnings.some(item => item.kind === 'prescription') ? `<li>${h(t('Hospital orders still active ({count}): {list}', { count: warnings.filter(item => item.kind === 'prescription').length, list: warnings.filter(item => item.kind === 'prescription').map(item => recordText(item.name)).join(', ') }))}</li>` : ''}${open.filter(item => !tasks.some(task => task.id === item.taskId)).map(item => `<li>${item.critical ? `<strong>${h(item.text)}</strong>` : h(item.text)}${item.deviceId ? ` <button type="button" class="text-button" data-nu-remove="${h(item.deviceId)}">${h(t('Remove device'))}</button>` : ''}${item.acknowledge ? ` <button type="button" class="text-button" data-acknowledge="${h(item.acknowledge)}">${h(t('Review and acknowledge'))}</button>` : ''}${item.order ? ` <button type="button" class="text-button" data-order-detail="${h(item.order)}">${h(t('Open order'))}</button>` : ''}</li>`).join('')}</ul>${warnings.length || homeOpen || open.some(item => !item.info) ? `<label class="check-row"><input type="checkbox" id="adt-confirm" required/> ${h(t('I have reviewed these and want to discharge the patient.'))}</label>` : ''}</div>` : '';
  // SIM12 4W8: ending the hospital prescriptions is right, but what continues at the receiving unit must be on the discharge (home) list.
  const notListed = medicines.filter(med => !(current.homeMedications || []).some(item => item.status === 'Taking' && (med.drugId ? item.drugId === med.drugId : item.name.toLowerCase() === med.name.toLowerCase())));
  // SIM12 4W7, 5W4: the handover to the receiving institution and the transport are booked from here, before the departure.
  // SIM13 5D18, 5D19: the stay's aftercare request and booked transport prefill the receiving institution and departure transport.
  const aftercare = inpatient ? (current.careTransitions || []).findLast(row => row.kind === 'Aftercare' && row.encounterId === encounterId) : null;
  const booked = inpatient ? (current.transports || []).findLast(item => item.encounterId === encounterId && ['Booked', 'Accepted'].includes(item.status)) : null;
  const user = app.state.currentUser, request = ['doctor', 'resident'].includes(user?.role) ? `<button type="button" class="text-button" data-care-transition-new="Aftercare">${h(t('Transfer request to the receiving institution'))}</button>` : '';
  const departure = inpatient ? `<div id="adt-receiving-fields" class="stack" ${aftercare ? '' : 'hidden'}>${field('Receiving institution and unit', input('adt-receiving', 'Receiving institution and unit', `maxlength="160" value="${h(aftercare?.targetWard || '')}"`))}${aftercare ? '' : request}${notListed.length ? `<p class="small mc-alert-major" role="note">${h(t('Not on the home medication list, which is the discharge list: {list}. Add what continues at the receiving unit (e.g. an IV antibiotic, given by a care provider) before discharge.', { list: notListed.map(med => `${recordText(med.name)} ${recordText(med.dose)}`).join(', ') }))}</p>` : ''}</div><div class="field-grid">${field('Departure transport', input('adt-transport', 'Departure transport', `maxlength="120" data-suggestions="adt-transport-options" value="${h(booked ? `${t(booked.mode)} · ${app.stamp(booked.time)}` : '')}"`) + `<datalist id="adt-transport-options">${departureTransports.map(item => `<option value="${h(t(item))}"></option>`).join('')}</datalist>`)}${field('Escort', input('adt-escort', 'Escort', 'maxlength="120" data-suggestions="adt-escort-options"') + `<datalist id="adt-escort-options">${departureEscorts.map(item => `<option value="${h(t(item))}"></option>`).join('')}</datalist>`)}</div>${allows(user, 'bookTransport') ? `<div><button type="button" class="text-button" data-transport-calendar>${h(t('Book transport'))}</button></div>` : ''}${checklist('End the active hospital prescriptions at discharge ({count})', medicines, 'data-adt-stop-medication', med => [`${recordText(med.name)} ${recordText(med.dose || '')}`.trim(), true])}${checklist('Close the open tasks of this stay at discharge ({count})', tasks, 'data-adt-close-task', task => [`${recordText(task.label)}${task.dueAt ? ` · ${app.stamp(task.dueAt)}` : ''}`, !taskNeedsOutcome(task), taskNeedsOutcome(task) ? t('High priority: complete it with its outcome, or tick to cancel it') : ''])}` : '';
  app.openDialog(visit ? 'Finish visit' : 'Discharge patient', `<form id="adt-discharge-form" class="stack" data-encounter="${h(encounter.id)}" data-planned="${h(at)}">${app.patientIdentity()}<p class="small muted">${r(encounter.label)} · ${app.date(encounter.start, { year: 'numeric' })}</p>${app.timeField('adt-time', visit ? 'End time' : 'Discharge time', at || now)}${errorBox('adt-time-error')}${field('Destination', select('adt-destination', 'Destination', dischargeDestinations.filter(item => canAdmit(app.state.currentUser) || item !== 'Deceased').map(item => [item, r(item)]), aftercare ? 'Other hospital' : 'Home'))}${departure}${review}${deathReview}<div id="adt-own-fields" class="stack" hidden>${field('Explanations and risks discussed', '<textarea id="adt-explanations" maxlength="2000" rows="3"></textarea>')}${field('Follow-up plan', '<textarea id="adt-followup" maxlength="2000" rows="3"></textarea>')}<p class="small muted">${h(t('The Refusal of treatment form is configurable in the forms library.'))}</p></div>${errorBox()}</form>`, footer('adt-discharge-form', visit ? 'Finish visit' : 'Discharge'), visit ? 'Outpatient visit' : 'Discharge');
}

function save(form) {
  const value = id => inputValue(app.dialog.querySelector('#' + id))?.trim() || '';
  const patientPath = `patients/${encodeURIComponent(app.state.patientId)}`;
  if (form.matches('.adt-registration')) {
    const kin = form.querySelector('.adt-kin');
    if (kin && (value('adt-kin-name') || value('adt-kin-phone') || value('adt-kin-relation')) && (!value('adt-kin-name') || !value('adt-kin-relation'))) {
      kin.open = true;
      form.querySelector(value('adt-kin-name') ? '#adt-kin-relation' : '#adt-kin-name').focus();
      return showError('Enter the contact person’s name and relationship to the patient.');
    }
  }
  if (form.id === 'adt-duplicate-form') return app.saveChange(`${patientPath}/duplicate`, { duplicateOf: value('adt-duplicate-of'), reason: value('adt-reason') }, 'Marked as a possible duplicate. Administrators are notified.', { errorId: 'dialog-error' });
  if (form.id === 'adt-merge-form') { const into = form.dataset.target; return app.saveChange(`${patientPath}/merge`, { targetId: into }, 'Records merged.', { errorId: 'dialog-error', afterSave: () => app.selectPatient(into) }); }
  if (form.id === 'adt-register-form' || form.id === 'adt-identify-form' || form.id === 'adt-correct-form') {
    const { parsed, existing } = codeHint();
    if (existing) return showError('A patient with this personal identification code is already registered.');
    if (!parsed) return showError('Enter a valid Estonian personal identification code.');
    if (form.id === 'adt-correct-form') return app.saveChange(`${patientPath}/correct-identity`, { name: value('adt-name'), personalCode: value('adt-code'), reason: value('adt-reason') }, 'Identity corrected.', { errorId: 'dialog-error' });
    if (form.id === 'adt-identify-form') return app.saveChange(`${patientPath}/identify`, { name: value('adt-name'), personalCode: value('adt-code') }, 'Patient identified.', { errorId: 'dialog-error' });
    return register({ name: value('adt-name'), personalCode: value('adt-code'), contact: contactOf(value) });
  }
  if (form.id === 'adt-foreign-form') return register({ name: value('adt-name'), documentType: value('adt-doc-type'), documentNumber: value('adt-doc-number'), country: value('adt-country'), nationality: value('adt-nationality') || null, dob: value('adt-dob'), sex: value('adt-sex'), contact: contactOf(value) });
  if (form.id === 'adt-unknown-form') {
    const sex = value('adt-sex'), age = Number(value('adt-age'));
    return register({ unknown: true, sex, age, name: t(sex === 'Male' ? 'Unknown man, about {age}' : 'Unknown woman, about {age}', { age }) });
  }
  const place = record().patient.location;
  // SIM13 2N12: an untouched time means now; a changed one records when the patient actually left or returned.
  let movedAt = {};
  if (['adt-return-form', 'adt-away-form', 'adt-transfer-form'].includes(form.id)) try { const input = app.dialog.querySelector('#adt-moved-at'); if (input.value !== input.defaultValue) movedAt = { at: app.readInputTime('#adt-moved-at') }; } catch (error) { return showError(error.message); }
  if (form.id === 'adt-return-form') return app.saveChange(`${patientPath}/details/location`, { value: { setting: place.setting, ward: place.ward, bed: place.bed, ...movedAt } }, 'Patient is back on the ward.', { method: 'PUT', errorId: 'dialog-error' });
  if (form.id === 'adt-away-form') return app.saveChange(`${patientPath}/details/location`, { value: { setting: place.setting, ward: place.ward, bed: place.bed, away: value('adt-away'), ...movedAt } }, 'Temporary location recorded.', { method: 'PUT', errorId: 'dialog-error' });
  if (form.id === 'adt-provider-form') return app.saveChange(`${patientPath}/encounters/${encodeURIComponent(form.dataset.encounter)}/provider-transfer`, { providerId: value('adt-provider'), departmentId: form.querySelector('#treating-unit')?.value, ward: value('adt-ward'), bed: value('adt-bed') || null, reason: value('adt-reason'), responsibleUserId: value('adt-responsible') }, 'Provider transfer recorded.', { errorId: 'dialog-error', afterSave: () => { app.state.encounterId = chartEncounterId(record()); } });
  if (form.id === 'adt-transfer-form') return app.saveChange(`${patientPath}/encounters/${encodeURIComponent(form.dataset.encounter)}/transfer`, { previousWard: form.dataset.previousWard, previousBed: form.dataset.previousBed || null, ...movedAt, previousDepartmentId: form.querySelector('.bed-service')?.dataset.previousUnit, departmentId: form.querySelector('#treating-unit')?.value, ward: value('adt-ward'), bed: value('adt-bed') || null, reason: value('adt-reason'), nurseId: value('adt-nurse') || null, ...(app.dialog.querySelector('#adt-responsible') && value('adt-responsible') !== form.dataset.responsible ? { responsibleUserId: value('adt-responsible') || null } : {}) }, 'Transfer recorded.', { errorId: 'dialog-error' });
  if (form.id === 'adt-convert-form') return app.saveChange(`${patientPath}/encounters/${encodeURIComponent(form.dataset.encounter)}/type`, { type: 'Inpatient', departmentId: form.querySelector('#treating-unit')?.value, ward: value('adt-ward'), bed: value('adt-bed') || null, reason: value('adt-reason'), responsibleUserId: value('adt-responsible') }, 'The case continues as an inpatient stay.', { errorId: 'dialog-error' });
  if (form.id === 'adt-admit-form') {
    let start;
    try { start = app.dialog.querySelector('#adt-start') ? app.readInputTime('#adt-start') || undefined : undefined; } catch (error) { return showError(error.message); }
    return app.saveChange(`${patientPath}/encounters`, { type: 'Inpatient', departmentId: form.querySelector('#treating-unit')?.value, ward: value('adt-ward'), bed: value('adt-bed') || null, reason: value('adt-reason'), responsibleUserId: value('adt-responsible'), ...(start ? { start } : {}) }, 'Patient admitted.', { errorId: 'dialog-error', afterSave: () => { app.state.encounterId = chartEncounterId(record()); } });
  }
  if (form.id === 'adt-visit-form') {
    const [clinic, room] = value('adt-room').split('|');
    // The new visit becomes the chart's selected encounter, so the next order goes to it.
    return app.saveChange(`${patientPath}/encounters`, { type: 'Outpatient', clinic, room, reason: value('adt-reason'), responsibleUserId: value('adt-responsible') }, 'Visit started.', { errorId: 'dialog-error', afterSave: () => { app.state.encounterId = activeEncounter(record(), 'Outpatient')?.id ?? app.state.encounterId; const then = visitStarted; visitStarted = null; then?.(); } });
  }
  const checkedIds = attribute => [...app.dialog.querySelectorAll(`[${attribute}]:checked`)].map(box => box.getAttribute(attribute));
  let time;
  try { const input = app.dialog.querySelector('#adt-time'); time = input.value === input.defaultValue ? form.dataset.planned || null : app.readInputTime('#adt-time'); } catch (error) { return showError(error.message); }
  // Inpatient departure details: receiving institution, transport, escort, and whether hospital prescriptions end now.
  const departure = app.dialog.querySelector('#adt-transport') ? { receivingHospital: receivingDestinations.includes(value('adt-destination')) ? value('adt-receiving') || null : null, transport: value('adt-transport') || null, escort: value('adt-escort') || null, stopMedications: checkedIds('data-adt-stop-medication'), closeTasks: checkedIds('data-adt-close-task') } : {};
  // A booked visit finishes through its appointment, so the schedule shows it finished too (N11); the outcome is asked either way (CK8).
  const visit = record().encounters.find(item => item.id === form.dataset.encounter), booked = visit?.appointmentId && (app.state.outpatient?.appointments || []).find(item => item.id === visit.appointmentId && ['Arrived', 'Called in'].includes(item.status));
  const outcome = { destination: value('adt-destination'), ...(time ? { time } : {}), confirmWarnings: Boolean(app.dialog.querySelector('#adt-confirm')?.checked || app.dialog.querySelector('#adt-death-confirm:checked:enabled')) };
  if (outcome.destination === 'At own request') Object.assign(outcome, { explanations: value('adt-explanations'), followUp: value('adt-followup') });
  if (booked) return app.saveChange(`appointments/${encodeURIComponent(booked.id)}/finish`, { expectedVersion: booked.version, ...outcome }, 'Visit ended.', { errorId: 'dialog-error' });
  app.saveChange(`${patientPath}/encounters/${encodeURIComponent(form.dataset.encounter)}/discharge`, { ...outcome, ...departure }, visit?.type === 'Outpatient' ? 'Visit ended.' : 'Patient discharged.', { errorId: 'dialog-error' });
}
const contactOf = value => ({ address: value('adt-address') || null, phone: value('adt-phone') || null, email: value('adt-email') || null, nextOfKin: value('adt-kin-name') ? { name: value('adt-kin-name'), relation: value('adt-kin-relation'), phone: value('adt-kin-phone') || null } : null });
// SIM14 4O10: a discharge or visit end time in the future is flagged while it is typed, not only on saving.
function checkFutureTime(input) {
  let future = false;
  try { future = Date.parse(app.readInputTime('#adt-time')) > Date.parse(getDemoNow()); } catch { /* still typing */ }
  input.setAttribute('aria-invalid', String(future));
  const box = app.dialog.querySelector('#adt-time-error');
  box.textContent = future ? t('The discharge time cannot be in the future.') : '';
  box.hidden = !future;
}
function returnToPicker(patientId) {
  const { pickerId, eligible } = registration;
  if (!app.resumeDialogWith(pickerId)) return;
  const select = app.dialog.querySelector('#' + pickerId);
  // Reusing the already selected patient must not clear their referral.
  if (select.value !== patientId) selectRegisteredPatient(select, eligible(), patientId);
  app.dialog.querySelector('#dialog-error').hidden = true;
}
function register(body) {
  const { pickerId, afterSave } = registration;
  app.saveChange('patients', body, 'Patient registered.', {
    errorId: 'dialog-error', keepDialog: Boolean(pickerId),
    afterSave: ({ registeredPatientId }) => (pickerId ? returnToPicker : afterSave || app.selectPatient)(registeredPatientId),
  });
}

export function installAdt(context) {
  app = context;
  app.dialog.addEventListener('change', event => {
    if (event.target.id !== 'adt-destination') return;
    const destination = event.target.value;
    app.dialog.querySelector('#adt-own-fields').hidden = destination !== 'At own request';
    const receiving = app.dialog.querySelector('#adt-receiving-fields');
    if (receiving) receiving.hidden = !receivingDestinations.includes(destination);
    const review = app.dialog.querySelector('#adt-death-review');
    if (review) {
      const confirm = review.querySelector('input');
      confirm.checked = false;
      review.hidden = confirm.disabled = destination !== 'Deceased';
    }
  });
  app.dialog.addEventListener('click', event => { const id = event.target.closest('[data-adt-home-review]')?.dataset.adtHomeReview; if (id) app.showHomeReview(() => showDischarge(id)); });
  const click = event => {
    const target = event.target.closest('[data-adt], [data-adt-open], [data-adt-merge]');
    if (!target) return;
    if (target.dataset.adtOpen) {
      const current = target.closest('#adt-register-form') && registration;
      if (current?.pickerId) {
        if (current.eligible().some(item => item.patient.id === target.dataset.adtOpen)) return returnToPicker(target.dataset.adtOpen);
        return codeHint();
      }
      app.dialog.close();
      (current?.afterSave || app.selectPatient)(target.dataset.adtOpen);
      return;
    }
    if (target.dataset.adtMerge) { const into = target.dataset.adtMerge; app.saveChange(`patients/${encodeURIComponent(app.state.patientId)}/merge`, { targetId: into }, 'Case added to the identified patient.', { errorId: 'dialog-error', afterSave: () => app.selectPatient(into) }); return; }
    if (target.dataset.adt === 'clear-duplicate') return app.saveChange(`patients/${encodeURIComponent(app.state.patientId)}/duplicate`, { duplicateOf: null }, 'Duplicate mark cleared.');
    if (target.dataset.adt === 'returned') return app.openDialog('Back on the ward', `<form id="adt-return-form" class="stack">${app.patientIdentity()}${app.timeField('adt-moved-at', 'Time back on the ward', getDemoNow())}${errorBox()}</form>`, footer('adt-return-form', 'Save'), 'Admission');
    ({ away: showAway, 'take-over': () => takeOver(target.dataset.encounterId), 'provider-transfer': () => showProviderTransfer(target.dataset.encounterId), 'ward-transfer': () => showWardTransfer(target.dataset.encounterId), register: () => showRegister({ pickerId: target.dataset.adtPicker }), unknown: () => registrationCard('unknown'), foreign: () => registrationCard('foreign'), duplicate: showDuplicate, 'merge-duplicate': showMergeDuplicate, correct: showCorrect, identify: showIdentify, admit: () => showAdmit(), 'newborn-admit': () => { const id = target.dataset.adtPatient; app.selectPatient(id); if (app.state.patientId === id) showAdmit(); }, convert: () => showAdmit(record().encounters.find(item => item.id === target.dataset.encounterId)), visit: () => showVisit(), discharge: () => showDischarge(target.dataset.encounterId) })[target.dataset.adt]?.();
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('submit', event => { if (event.target.id.startsWith('adt-')) { event.preventDefault(); save(event.target); } });
  app.dialog.addEventListener('input', event => { if (event.target.id === 'adt-code') codeHint(); if (event.target.id === 'adt-time') checkFutureTime(event.target); });
  app.dialog.addEventListener('change', event => { if (event.target.id === 'adt-time') checkFutureTime(event.target); });
  app.dialog.addEventListener('change', event => { if (event.target.id === 'adt-ward') refreshBedField(app.dialog.querySelector('#adt-bed'), event.target.value, record()); });
}
