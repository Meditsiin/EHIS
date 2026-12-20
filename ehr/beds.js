// Round 2 beds (r5): bed profiles with alerts and restrictions, bed bookings for a patient and dates, planned
// discharge times, the all-wards bed overview, the bed calendar and moving patients by drag and drop.
import { t, recordText } from './i18n.js';
import { tallinnDate, addDays, today, getDemoNow } from './model.js';
import { serviceField } from './bed-capacity-view.js';
import { effectiveRows, treatingId } from './bed-capacity.js';
import { departments, hasBeds, getWardBeds, settableBedStatuses, bedStatusDescription, canReadWard, canReadWardPatient, canPlacePatient, bedChoices, wardRooms, roomKinds, roomKindLabels, bedTagLink } from './wards.js';
import { canManageBeds, canFinishCleaning, canManageCare, assignmentFor, staff } from './care-teams.js';
import { staffPicker } from './staff-search.js';
import { activeEncounter, canAdmit, canRegister, plannedDestinations, receivingDestinations } from './adt.js';
import { allows } from './permissions.js';
import { patientPicker } from './patient-search.js';
import { activeIsolation } from './infection-oncology.js';
import { limitsLabel, limitsDecision, treatmentLimits, caseDetail } from './patient-case.js';
import { inputValue, h, r, field, select, searchableSelect, footer, errorBox, showError, icon, menuItem, decimal, decimalText, decimalInput } from './views.js';
import { calendarNavigation, handleCalendarNavigation } from './scheduling.js';

const fail = (status, message, details) => { throw Object.assign(new Error(message), { status, details }); };
export const inpatientWards = () => departments.filter(item => !item.emergency).flatMap(department => department.wards.map(ward => ({ ...ward, department })));
export const wardByLabel = label => inpatientWards().find(ward => ward.label === label);
// Bed names may contain a hyphen (17-1), so a bed id's ward is found by its prefix.
export const wardOfBed = bedId => inpatientWards().find(item => bedId.startsWith(item.id + '-'));
export const bedLabel = (wardLabel, number) => `${wardLabel} · Bed ${number}`;
const generalProfile = { label: 'General', sex: 'Any', ages: 'All ages', isolation: 'No', alert: '' };
export function profileOfBed(label, config) {
  const name = config.beds.find(item => item.label === label)?.profile || 'General';
  return config.bedProfiles.find(item => item.label === name) || config.bedProfiles.find(item => item.label === 'General') || generalProfile;
}
// The plan (required bed profile, planned discharge) of the patient's current inpatient stay.
export const planFor = (record, plans = []) => { const stay = activeEncounter(record, 'Inpatient') || (record.patient.location.setting === 'Inpatient' ? { id: record.patient.encounterId || 'current' } : null); return stay ? plans.find(item => item.patientId === record.patient.id && item.encounterId === stay.id) || null : null; };
// Why a patient may not use a bed of this profile, or null.
export function bedRestriction(profile, patient, plan = null) {
  if (profile.sex !== 'Any' && patient.sex !== profile.sex) return profile.sex === 'Female' ? 'This bed is in a women’s room.' : 'This bed is in a men’s room.';
  if (profile.ages === 'Adults' && Number(patient.age) < 18) return 'This bed is for adults.';
  if (profile.ages === 'Children' && Number(patient.age) >= 18) return 'This bed is for children.';
  if (plan?.profile && plan.profile !== profile.label) return `The patient needs a bed with the ${plan.profile} profile.`;
  return null;
}
// Use the same rule for named transfers and automatic theatre placements.
// Anonymous bookings still block placement without revealing the booked patient's identity.
export function bedPlacementProblem(patient, ward, bed, { config, bookings = [], plan = null, day = today() }) {
  const restriction = config && bedRestriction(profileOfBed(bedLabel(ward, bed), config), patient, plan);
  if (restriction) return restriction;
  if (bookings.some(item => item.status === 'Booked' && (item.patientId !== patient.id || item.expectedAt && !item.newborn) &&
      item.ward === ward && item.bed === bed && item.from <= day && day < item.to)) return 'This bed is booked for another patient today.';
  return null;
}
const overlaps = (a, b) => a.from < b.to && b.from < a.to;
// Days [from, to) a bed is taken: open bookings, and the current patient until the planned discharge day (open-ended without one).
export function bedConflict(bedId, range, { records, bookings = [], plans = [], ignoreBooking = null, patientId = null }) {
  const ward = wardOfBed(bedId), number = bedId.slice((ward?.id.length ?? 0) + 1);
  if (bookings.some(item => item.status === 'Booked' && item.id !== ignoreBooking && item.ward === ward?.label && item.bed === number && overlaps(item, range))) return 'This bed is already booked for these dates.';
  const occupant = ward && getWardBeds(ward.id, records).find(item => item.id === bedId)?.patient;
  if (occupant && occupant.id !== patientId) {
    const record = records.find(item => item.patient.id === occupant.id), until = planFor(record, plans)?.plannedDischarge;
    if (!until || tallinnDate(until) > range.from) return 'The patient in this bed has no planned discharge before these dates.';
  }
  return null;
}
export function draftBooking(input, { record, config, records, bedStatuses = {}, bookings = [], plans = [] }) {
  const ward = wardByLabel(input.ward) || fail(400, 'Choose a known ward.');
  const bed = getWardBeds(ward.id, records, bedStatuses).find(item => item.label === `Bed ${input.bed}`) || fail(400, 'Choose a bed in this ward.');
  if (bed.status === 'Closed') fail(409, 'This bed is closed.');
  if (typeof input.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.from) || input.from < today() || input.from > addDays(today(), 90)) fail(400, 'Choose a start date within the next 90 days.');
  if (!Number.isInteger(input.nights) || input.nights < 1 || input.nights > 30) fail(400, 'Book 1 to 30 nights.');
  const range = { from: input.from, to: addDays(input.from, input.nights) };
  const restriction = bedRestriction(profileOfBed(bedLabel(ward.label, input.bed), config), input.expectedAt ? { age: 0 } : record.patient, null);
  if (restriction) fail(409, restriction);
  const conflict = bedConflict(bed.id, range, { records, bookings, plans, patientId: record.patient.id });
  if (conflict) fail(409, conflict);
  return { patientId: record.patient.id, patientName: record.patient.name, ward: ward.label, bed: input.bed, ...range, nights: input.nights };
}

// ---- Browser ----
let app = null;
const state = () => app.state;
const config = () => state().orderConfig;
const bookings = () => state().bedBookings || [];
const wardBookings = () => state().wardBookings ?? bookings();
const wardRecords = () => state().wardRecords ?? app.records();
const plans = () => state().bedPlans || [];
const dayText = day => app.date(day + 'T12:00:00Z', { weekday: 'short' });
const mayBook = () => state().role === 'clinician' && (canAdmit(state().currentUser) || Boolean(state().currentUser?.headOf) || allows(state().currentUser, 'manageBeds'));
const mayReserve = ward => ['nicu', 'postnatal'].includes(ward.id) && (mayBook() ||
  canRegister(state().currentUser) && canReadWard(state().currentUser, ward.id));
const bedBooking = (ward, bed, day = today()) => wardBookings().find(item => item.status === 'Booked' && item.ward === ward.label && item.bed === bed.label.replace(/^Bed /, '') && item.from <= day && day < item.to);
const nextBooking = (ward, bed) => wardBookings().filter(item => item.status === 'Booked' && item.ward === ward.label && item.bed === bed.label.replace(/^Bed /, '') && item.to > today()).toSorted((a, b) => a.from.localeCompare(b.from))[0];

// A patient whose chart the server withholds from this person: bed views name no one.
const hiddenPatient = (id, wardId) => {
  const record = app.records().find(item => item.patient.id === id);
  const ward = wardId || wardByLabel(record?.patient.location?.ward)?.id;
  if (!record || record.restricted) return true;
  if (ward === wardByLabel(record.patient.location?.ward)?.id && canReadWardPatient(state().currentUser, record)) return false;
  return Boolean(state().currentUser && !canReadWard(state().currentUser, ward));
};
// SIM17: a bed manager (manageBeds) sees and cancels her department's bookings without opening the charts.
const managedBooking = booking => allows(state().currentUser, 'manageBeds') && canManageBeds(state().currentUser, wardByLabel(booking.ward)?.department.id);
// Whoever made a booking keeps seeing it in another ward's calendar, unless the chart itself is restricted for them.
const hiddenBooking = booking => booking.anonymous || (hiddenPatient(booking.patientId, wardByLabel(booking.ward)?.id) && !managedBooking(booking) &&
  !(booking.bookedById && booking.bookedById === state().currentUser?.id && app.records().some(item => item.patient.id === booking.patientId && !item.restricted)));
const bookingText = booking => booking.expectedAt ? [t('Expected newborn'), app.stamp(booking.expectedAt), hiddenBooking(booking) ? '' : booking.patientName].filter(Boolean).join(' · ') : hiddenBooking(booking) ? t('Booked from {date}', { date: app.date(booking.from + 'T12:00:00Z') }) : t('Booked: {name} from {date}', { name: booking.patientName, date: app.date(booking.from + 'T12:00:00Z') });
const isolationText = patientId => activeIsolation(patientId, state().infectionOncology?.rows || []).map(row => `${recordText(row.agent)}: ${t(row.isolation)}`).join(', ');
// Moving an isolated patient (infection register or Patient details): a warning to choose an isolation room, or ''.
export function isolationWarning(patientId) {
  if (!app) return '';
  const patient = app.records().find(item => item.patient.id === patientId)?.patient;
  const text = [isolationText(patientId), ...caseDetail(patient || {}, 'isolation').map(item => [t(item.category), item.reason].filter(Boolean).join(': '))].filter(Boolean).join(', ');
  return text ? t('Isolation ({text}): choose an isolation room (⊘), not a shared room.', { text }) : '';
}
// SIM16 cohorting: the agent shared with every patient in a bed's room (a room's beds share the prefix of their name, 17-1 and
// 17-2), when the patient is isolated for it; '' otherwise. Such a bed is labelled and the isolation warning does not apply.
export function cohortAgent(patientId, bedNumber, beds, rows = state().infectionOncology?.rows || []) {
  const room = number => String(number).split('-')[0], agents = id => activeIsolation(id, rows).map(item => item.agentId);
  const others = beds.filter(bed => bed.patient && bed.patient.id !== patientId && bed.number !== bedNumber && room(bed.number) === room(bedNumber));
  const agent = agents(patientId).find(id => others.length && others.every(bed => agents(bed.patient.id).includes(id)));
  return agent ? activeIsolation(patientId, rows).find(item => item.agentId === agent).agent : '';
}
const cohortText = agent => agent ? ' · ' + t('Cohort: {agent}', { agent: recordText(agent) }) : '';
// A bed with the isolation-room profile (single room with its own toilet).
export const isolationBed = (wardLabel, number) => Boolean(app && config()) && profileOfBed(bedLabel(wardLabel, number), config()).isolation === 'Yes';
// Bed picker of the admission, transfer and ED departure dialogs: the ward's free beds (and the patient's own), isolation
// rooms named; an isolated patient is not preselected into a shared bed but into a free isolation room (SIM12 1D28, 5N1).
function bedOptionText(wardLabel, number, current, cohort) {
  const isolation = isolationBed(wardLabel, number) ? '⊘ ' + t('Isolation room') : '';
  return [recordText(`Bed ${number}`), isolation, t(current ? 'Current bed' : 'Free')].filter(Boolean).join(' · ') + cohortText(cohort);
}
function bedOptions(wardLabel, record, selected) {
  const ward = wardByLabel(wardLabel), readable = record && !record.restricted ? record : null;
  const beds = ward ? bedChoices(ward.id, readable ? [readable, ...wardRecords()] : wardRecords(), readable?.patient.id ?? null, state().bedStatuses) : [];
  const single = bed => isolationBed(wardLabel, bed.number);
  const pick = readable && isolationWarning(readable.patient.id) && !beds.some(bed => bed.number === selected && single(bed)) ? beds.find(bed => single(bed) && !bed.patient)?.number : selected;
  const all = ward && readable ? getWardBeds(ward.id, wardRecords(), state().bedStatuses) : [];
  const text = bed => bedOptionText(wardLabel, bed.number, Boolean(bed.patient), bed.patient ? '' : cohortAgent(readable?.patient.id, bed.number, all));
  return renderBedOptions(wardLabel, beds, pick, text);
}
function renderBedOptions(wardLabel, beds, pick, text) {
  return `<option value="">${h(t('Allocate a bed later'))}</option>${beds.length ? `<optgroup label="${h(t('Free beds · {ward}', { ward: recordText(wardLabel) }))}">${beds.map(bed => `<option value="${h(bed.number)}" ${bed.number === pick ? 'selected' : ''}>${h(text(bed))}</option>`).join('')}</optgroup>` : ''}`;
}
// SIM13 0D18: the label says that occupied and closed beds are not listed.
export const bedField = (id, wardLabel, record = null, selected = null) => field('Bed (free beds only)', `<span class="select-wrap"><select data-searchable id="${id}" data-ward="${h(wardLabel)}" aria-label="${h(t('Bed (free beds only)'))}">${bedOptions(wardLabel, record, selected == null ? null : String(selected))}</select></span>`);
// A changed ward lists its beds; choosing the same ward again keeps the chosen bed (SIM12 1N2: the bed was silently reset).
export function refreshBedField(bedSelect, wardLabel, record = null) {
  if (!bedSelect || bedSelect.dataset.ward === wardLabel) return;
  bedSelect.dataset.ward = wardLabel;
  bedSelect.innerHTML = bedOptions(wardLabel, record, null);
}
// The transfer refresh updates only this picker. A lost choice requires an explicit new choice.
export const unavailableTransferBed = '?';
export function updateTransferBedChoices(bedSelect, wardLabel, beds) {
  const selected = bedSelect.value;
  const lost = Boolean(selected && !beds.some(bed => bed.number === selected));
  const text = bed => bedOptionText(wardLabel, bed.number, bed.current, bed.cohort);
  bedSelect.innerHTML = (lost ? `<option value="${unavailableTransferBed}" disabled>${h(t('Choose a bed again'))}</option>` : '') + renderBedOptions(wardLabel, beds, selected, text);
  bedSelect.value = lost ? unavailableTransferBed : selected;
  return lost;
}
// Marks on a floor-plan bed (the symbols of the bed overview), and the same in words for its tooltip and label.
export function bedMarks(bed, ward, masked = false) {
  if (!app || !config()) return {};
  const profile = profileOfBed(bedLabel(ward.label, bed.number), config()), booking = nextBooking(ward, bed);
  const record = !masked && bed.patient && app.records().find(item => item.patient.id === bed.patient.id), until = record && planFor(record, plans())?.plannedDischarge;
  // SIM13 1N4: a patient admitted from the emergency department in the last 24 hours is marked with the handover time.
  const admission = record && activeEncounter(record, 'Inpatient'), fromEd = admission && (record.emergency || []).find(visit => visit.transfer?.admissionId === admission.id && !visit.transfer.cancelledAt && Date.parse(getDemoNow()) - Date.parse(visit.departedAt) < 86400000);
  const arrival = fromEd ? t('From ED {time}', { time: app.time(fromEd.departedAt) }) : '';
  return {
    marks: [arrival, record ? isolationText(record.patient.id) : '', record && limitsLabel(record.patient) ? `${treatmentLimits(record.patient).dnr ? 'DNR' : '⚑'} ${limitsDecision(record.patient)}`.trim() : '', profile.isolation === 'Yes' ? '⊘' : '', profile.sex === 'Female' ? '♀' : profile.sex === 'Male' ? '♂' : '', profile.alert ? '!' : '', booking ? '⧗' : ''].filter(Boolean).join(' '),
    details: [fromEd ? [t('From ED {time}', { time: app.stamp(fromEd.departedAt) }), fromEd.transfer.receivingNurse].filter(Boolean).join(' · ') : '', record ? isolationText(record.patient.id) : '', record && limitsLabel(record.patient) ? t('Treatment limitations') + ': ' + [limitsLabel(record.patient), limitsDecision(record.patient)].filter(Boolean).join(' · ') : '', profile.label !== 'General' ? recordText(profile.label) : '', recordText(profile.alert), until ? t('Planned discharge {time}', { time: app.stamp(until) }) : '', booking ? bookingText(booking) : ''].filter(Boolean).join(' · '),
  };
}
// Lines in the bed dialog: profile, isolation, sex, alert, booking and planned discharge.
function bedDecoration(bed, ward, masked = false) {
  if (!app || !config()) return '';
  const profile = profileOfBed(bedLabel(ward.label, bed.label.replace(/^Bed /, '')), config());
  const marks = [
    profile.label !== 'General' ? `<span class="bed-profile">${h(recordText(profile.label))}</span>` : '',
    profile.isolation === 'Yes' ? `<span class="bed-mark isolation" title="${h(t('Isolation room'))}">${h(t('Isolation'))}</span>` : '',
    profile.sex !== 'Any' ? `<span class="bed-mark">${h(t(profile.sex === 'Female' ? 'Women only' : 'Men only'))}</span>` : '',
  ].join('');
  const booking = nextBooking(ward, bed), record = !masked && bed.patient && app.records().find(item => item.patient.id === bed.patient.id);
  const until = record && planFor(record, plans())?.plannedDischarge;
  return `<span class="bed-extra">${marks}${record && isolationText(record.patient.id) ? `<small class="bed-alert">${h(isolationText(record.patient.id))}</small>` : ''}${profile.alert ? `<small class="bed-alert">${h(recordText(profile.alert))}</small>` : ''}${until ? `<small>${h(t('Planned discharge {time}', { time: app.stamp(until) }))}</small>` : ''}${booking ? `<small>${h(bookingText(booking))}</small>` : ''}${!bed.patient && bed.status !== 'Closed' && mayBook() ? `<button class="text-button" data-bed-book="${h(bed.id)}">${h(t('Book bed'))}</button>` : ''}${!bed.patient && bed.status === 'Available' && mayReserve(ward) ? `<button class="text-button" data-reserve-newborn="${h(bed.id)}">${h(t('Reserve for expected newborn'))}</button>` : ''}</span>`;
}
export const wardModeButtons = mode => [['overview', 'Bed overview'], ['calendar', 'Bed calendar']].map(([id, label]) => `<button data-ward="${id}" aria-pressed="${mode === id}">${h(t(label))}</button>`).join('');

// All wards of all departments: one row per ward with its beds as coloured chips, filtered by status and profile.
function overview() {
  const filter = state().bedFilter ||= { status: '', profile: '', sort: 'ward' };
  const statuses = ['Occupied', 'Available', 'Cleaning', 'Reserved', 'Closed'];
  const wards = inpatientWards().filter(ward => hasBeds(ward.id)).map(ward => {
    const beds = getWardBeds(ward.id, wardRecords(), state().bedStatuses).map(bed => ({ ...bed, profile: profileOfBed(bedLabel(ward.label, bed.label.replace(/^Bed /, '')), config()), booking: bedBooking(ward, bed) }));
    return { ward, beds, shown: beds.filter(bed => (!filter.status || bed.status === filter.status) && (!filter.profile || bed.profile.label === filter.profile)), free: beds.filter(bed => bed.status === 'Available' && !bed.booking).length };
  }).toSorted((a, b) => filter.sort === 'free' ? b.free - a.free : 0);
  const byProfile = config().bedProfiles.map(profile => [profile.label, wards.flatMap(item => item.beds).filter(bed => bed.profile.label === profile.label)]);
  const chip = (bed, ward) => `<span class="bed-chip ${bed.status.toLowerCase()}" title="${h(`${recordText(bed.label)} · ${t(bed.status)} · ${recordText(bed.profile.label)}${bed.patient && !hiddenPatient(bed.patient.id, ward.id) ? ' · ' + bed.patient.name : ''}`)}">${h(bed.label.replace(/^Bed /, ''))}${bed.patient && !hiddenPatient(bed.patient.id, ward.id) && isolationText(bed.patient.id) ? ` <b>${h(isolationText(bed.patient.id))}</b>` : ''}${bed.profile.isolation === 'Yes' ? ' ⊘' : ''}${bed.profile.sex === 'Female' ? ' ♀' : bed.profile.sex === 'Male' ? ' ♂' : ''}${bed.booking ? ' ⧗' : ''}</span>`;
  const controls = `<div class="ward-filters row wrap">${field('Bed status', select('bed-filter-status', 'Bed status', [['', h(t('All'))], ...statuses.map(item => [item, h(t(item))])], filter.status))}${field('Bed profile', searchableSelect('bed-filter-profile', 'Bed profile', [['', h(t('All'))], ...config().bedProfiles.map(item => [item.label, r(item.label)])], filter.profile))}${field('Sort by', select('bed-filter-sort', 'Sort by', [['ward', h(t('Ward'))], ['free', h(t('Free beds'))]], filter.sort))}${state().currentUser?.admin || state().currentUser?.headOf ? `<button class="secondary-button" data-adm-edit="order-bedProfiles">${h(t('Bed profiles'))}</button><button class="secondary-button" data-adm-edit="order-beds">${h(t('Bed profile assignments'))}</button>` : ''}</div>`;
  const table = `<div class="table-scroll"><table><thead><tr><th>${h(t('Department'))}</th><th>${h(t('Ward'))}</th><th>${h(t('Free beds'))}</th><th>${h(t('Beds'))}</th></tr></thead><tbody>${wards.map(({ ward, shown, free }) => `<tr><td>${r(ward.department.label)}</td><td><button class="text-button" data-bed-ward="${h(ward.department.id)}|${h(ward.id)}">${r(ward.label)}</button></td><td>${free}</td><td><div class="bed-chips">${shown.map(bed => chip(bed, ward)).join('') || `<span class="muted small">${h(t('No beds match these filters.'))}</span>`}</div></td></tr>`).join('')}</tbody></table></div>`;
  const profiles = `<div class="ward-counters row wrap">${byProfile.map(([label, beds]) => `<span class="badge neutral">${r(label)}: ${h(t('{free} free of {total}', { free: beds.filter(bed => bed.status === 'Available' && !bed.booking).length, total: beds.length }))}</span>`).join('')}</div>`;
  return `<section class="panel"><div class="panel-header wrap"><div><h2>${h(t('Bed overview'))}</h2><p>${h(t('Every ward of every department. ⊘ isolation room · ♀ ♂ single-sex room · ⧗ booked today.'))}</p></div><div class="segmented">${legacyModes()}${wardModeButtons('overview')}</div></div><div class="panel-body stack">${controls}${profiles}</div>${table}</section>`;
}
const legacyModes = () => `<button data-ward="map" aria-pressed="false">${h(t('Ward layout'))}</button><button data-ward="list" aria-pressed="false">${h(t('Patient list'))}</button>`;

// The selected ward's beds over the next 14 days: occupancy until the planned discharge, and bookings.
function calendar() {
  const ward = inpatientWards().find(item => item.id === state().wardId) || inpatientWards()[0];
  const start = state().bedCalendarStart || today(), days = Array.from({ length: 14 }, (_, index) => addDays(start, index));
  const beds = getWardBeds(ward.id, wardRecords(), state().bedStatuses);
  const cell = (bed, day) => {
    const booking = wardBookings().find(item => item.status === 'Booked' && item.ward === ward.label && item.bed === bed.label.replace(/^Bed /, '') && item.from <= day && day < item.to);
    if (booking) return hiddenBooking(booking) ? `<td class="bed-day booked" title="${h(t('Booked'))}">⧗</td>` : `<td class="bed-day booked"><button class="text-button" data-bed-booking="${h(booking.id)}" title="${h(booking.patientName)}">${h(initials(booking.patientName))}</button></td>`;
    if (bed.patient) {
      const record = wardRecords().find(item => item.patient.id === bed.patient.id);
      const until = record && !record.wardRestricted ? planFor(record, plans())?.plannedDischarge : null;
      if (!until || tallinnDate(until) > day || (tallinnDate(until) === day)) return hiddenPatient(bed.patient.id, ward.id) ? `<td class="bed-day occupied" title="${h(t('Occupied'))}">●</td>` : `<td class="bed-day occupied" title="${h(bed.patient.name)}">${h(initials(bed.patient.name))}${isolationText(bed.patient.id) ? `<small class="bed-alert">${h(isolationText(bed.patient.id))}</small>` : ''}</td>`;
    }
    if (bed.status === 'Closed') return `<td class="bed-day closed">${h(t('Closed'))}</td>`;
    return `<td class="bed-day">${mayBook() && day >= today() ? `<button class="text-button" data-bed-book="${h(bed.id)}" data-bed-from="${day}" aria-label="${h(t('Book {bed} from {date}', { bed: recordText(bed.label), date: dayText(day) }))}">+</button>` : ''}</td>`;
  };
  return `<section class="panel"><div class="panel-header wrap"><div><h2>${h(t('Bed calendar'))} · ${r(ward.label)}</h2><p>${h(t('Occupied beds stay taken until the planned discharge day. Book a free bed for a planned admission.'))}</p></div><div class="segmented">${legacyModes()}${wardModeButtons('calendar')}</div></div><div class="panel-body">${calendarNavigation({ prefix: 'bed-calendar', date: start, range: 'week', ranges: [], dateId: 'bed-calendar-day', today: today() })}</div><div class="table-scroll"><table class="bed-calendar"><thead><tr><th>${h(t('Bed'))}</th>${days.map(day => `<th>${h(dayText(day))}</th>`).join('')}</tr></thead><tbody>${beds.map(bed => `<tr><th>${r(bed.label)}</th>${days.map(day => cell(bed, day)).join('')}</tr>`).join('')}</tbody></table></div></section>`;
}
// Calendar cells are narrow: initials, with the full name in the tooltip.
// X25: the nurse taking the patient is assigned with the bed, as in the transfer dialog (optional; care-team changers only).
const nursePicker = () => canManageCare(state().currentUser) ? staffPicker('bed-nurse', 'Receiving nurse', staff.filter(person => person.role === 'nurse'), '') : '';
const initials = name => String(name).split(/\s+/).map(part => part[0] || '').join('').toUpperCase();
export const renderBedView = mode => mode === 'calendar' ? calendar() : overview();

function showBook(bedId, from = today(), newborn = false) {
  const ward = inpatientWards().find(item => bedId.startsWith(item.id + '-')), number = bedId.slice(ward.id.length + 1);
  const candidates = app.records().filter(item => !item.restricted && (newborn
    ? item.specialties?.some(row => ['pregnancy', 'labour'].includes(row.kind) && row.status === 'Active')
    : !activeEncounter(item, 'Inpatient') && item.patient.location.setting !== 'Inpatient'));
  // SIM17: a bed manager moves a booking (cancel, then book again) for a patient whose chart she does not read.
  if (!newborn) for (const item of wardBookings()) if (!item.expectedAt && item.ward === ward.label && managedBooking(item) && !candidates.some(row => row.patient.id === item.patientId)) candidates.push({ patient: { id: item.patientId, name: item.patientName } });
  const profile = profileOfBed(bedLabel(ward.label, number), config());
  // SIM17 BED-2: opened from a bed view, so the chart that happens to be open is not a default patient.
  app.openDialog(newborn ? 'Reserve for expected newborn' : 'Book bed', `<form id="bed-book-form" class="stack" data-ward="${h(ward.label)}" data-bed="${h(number)}"><p><strong>${r(ward.label)} · ${h(t('Bed {number}', { number }))}</strong> · ${r(profile.label)}${profile.alert ? ` · ${r(profile.alert)}` : ''}</p>${serviceField(ward.label)}${patientPicker('bed-patient', newborn ? 'Mother' : 'Patient', candidates)}${newborn ? '' : `<p class="small muted">${h(t('A patient already in hospital moves here by a transfer planned by their team.'))}</p>`}<div class="field-grid">${newborn ? app.timeField('bed-expected', 'Expected time of arrival', new Date(Date.parse(getDemoNow()) + 3600000).toISOString()) : field('From date', `<input type="date" id="bed-from" aria-label="${h(t('From date'))}" value="${h(from)}" min="${today()}" required/>`)}${field('Nights', `<input type="number" id="bed-nights" aria-label="${h(t('Nights'))}" min="1" max="30" value="2" required/>`)}</div>${field('Reason', `<input id="bed-reason" aria-label="${h(t('Reason'))}" maxlength="200" required/>`)}${errorBox()}</form>`, footer('bed-book-form', 'Book bed'), 'Bed booking');
}
export function showBooking(id) {
  const item = wardBookings().find(entry => entry.id === id);
  const record = item && app.records().find(entry => entry.patient.id === item.patientId);
  if (!item || item.anonymous || (!managedBooking(item) && (!record || record.restricted))) return;
  const rows = [[item.expectedAt && !item.newborn ? 'Mother' : 'Patient', h(item.patientName)], ...(item.expectedAt ? [['Expected time of arrival', app.stamp(item.expectedAt)]] : []), ...(item.departmentId ? [['Treating department', r(state().capacity.services.find(unit => unit.id === item.departmentId)?.label || item.departmentId)]] : []), ['Bed', `${r(item.ward)} · ${h(t('Bed {number}', { number: item.bed }))}`], ['From', app.date(item.from + 'T12:00:00Z', { year: 'numeric' })], ['Nights', h(item.nights)], ['Reason', r(item.reason)], ['Status', r(item.status)], ['Booked by', `${h(item.bookedBy)} · ${app.stamp(item.createdAt)}`]];
  const open = item.status === 'Booked' && (mayBook() || item.expectedAt && mayReserve(wardByLabel(item.ward)));
  app.openDialog('Bed booking', `<dl class="source-details">${rows.map(([label, value]) => `<dt>${h(t(label))}</dt><dd>${value}</dd>`).join('')}</dl>${errorBox()}`, `${open ? `<button class="secondary-button" data-bed-cancel="${h(item.id)}">${h(t('Cancel booking'))}</button>` : ''}${open && !item.expectedAt && item.from <= today() && canAdmit(state().currentUser) ? `<button class="primary-button" data-bed-admit="${h(item.id)}">${h(t('Admit from booking'))}</button>` : ''}`, 'Bed booking');
}
function showCancelBooking(id) {
  const item = wardBookings().find(entry => entry.id === id);
  if (!item || item.status !== 'Booked') return;
  const record = app.records().find(entry => entry.patient.id === item.patientId);
  const identity = hiddenBooking(item) ? `<p>${h(t('Not your patient'))}</p>` : record && !record.restricted ? app.patientIdentity(record.patient) : `<p><strong>${h(item.patientName)}</strong></p>`;
  app.openDialog('Cancel booking', `<form id="bed-cancel-form" class="stack" data-booking="${h(item.id)}" data-version="${item.version}">${identity}<p><strong>${r(item.ward)} · ${h(t('Bed {number}', { number: item.bed }))}</strong><br>${app.date(item.from + 'T12:00:00Z', { year: 'numeric' })} – ${app.date(item.to + 'T12:00:00Z', { year: 'numeric' })}</p>${field('Cancellation reason', '<textarea id="bed-cancel-reason" maxlength="200" rows="2" required></textarea>')}${errorBox()}</form>`, footer('bed-cancel-form', 'Cancel booking'), 'Bed booking');
}
// A bed's details. The department head or an administrator also sets a free bed's status, renames a free bed and moves
// it on the floor plan (typed here, or dragged on the plan while editing it). SIM17: position and NFC tag only while editing the plan.
function showBed(bedId) {
  const ward = wardOfBed(bedId), beds = ward ? getWardBeds(ward.id, wardRecords(), state().bedStatuses) : [], bed = beds.find(item => item.id === bedId);
  if (!bed) return;
  // A keyboard alternative to dragging: a free bed takes one of the ward's patients awaiting a bed.
  const awaiting = bed.status === 'Available' && !bed.patient && mayPlace() ? awaitingBed(ward, beds) : [];
  // A shared bed names the waiting patients in isolation, so they go to an isolation room instead.
  const shared = !isolationBed(ward.label, bed.number), isolated = patient => !shared ? '' : cohortAgent(patient.id, bed.number, beds) ? cohortText(cohortAgent(patient.id, bed.number, beds)) : isolationWarning(patient.id) ? ` · ⚠ ${t('Isolation')}` : '';
  const place = awaiting.length ? `<form id="bed-assign-form" class="stack" data-ward="${h(ward.label)}">${field('Place patient here', select('bed-assign-patient', 'Place patient here', awaiting.map(({ patient }) => [patient.id, h(patient.name + isolated(patient))])))}<input type="hidden" id="bed-assign-bed" value="${h(bed.number)}"/>${nursePicker()}<div><button type="submit" class="secondary-button">${h(t('Place patient'))}</button></div></form>` : '';
  const masked = Boolean(bed.patient) && hiddenPatient(bed.patient.id, ward.id), manage = canManageBeds(state().currentUser, ward.department.id);
  const form = manage ? `<form id="bed-place-form" class="stack" data-bed="${h(bed.id)}">${bed.patient ? '' : field('Bed status', select('bed-status', 'Bed status', settableBedStatuses.map(status => [status, h(t(status))]), bed.status))}${field('Bed name', `<input id="bed-name" aria-label="${h(t('Bed name'))}" maxlength="8" value="${h(bed.number)}" required/>`)}<p class="small muted">${h(t('Name a bed after its room: 12 in a single room, 4-1 and 4-2 in a shared room, INT-1 in the intensive care room. A bed is renamed while it is free.'))}</p>${state().planEdit ? `<div class="field-grid">${percentField('bed-x', 'From the left (%)', bed.x)}${percentField('bed-y', 'From the top (%)', bed.y)}</div>` : `<input type="hidden" id="bed-x" value="${h(decimalText(bed.x))}"/><input type="hidden" id="bed-y" value="${h(decimalText(bed.y))}"/>`}</form>${state().planEdit ? bedTag(ward.id, bed.number) : ''}` : '';
  app.openDialog('Bed', `<p><strong>${r(ward.label)} · ${r(bed.label)}</strong> · ${h(bed.patient ? (masked ? t('Occupied') : bed.patient.name) : `${t(bed.status)} · ${t(bedStatusDescription[bed.status])}`)}</p>${bedDecoration(bed, ward, masked)}${place}${form}${errorBox()}`, manage ? footer('bed-place-form', 'Save bed', ((state().planEdit || bed.temporary) && !bed.patient ? `<button class="secondary-button" data-bed-remove="${h(bed.id)}">${h(t('Remove bed'))}</button>` : '') + (state().planEdit && 'NDEFReader' in window ? `<button type="button" class="secondary-button" data-bed-tag="${h(tagLink(ward.id, bed.number))}">${h(t('Write NFC tag'))}</button>` : '')) : `${bed.status === 'Cleaning' && canFinishCleaning(state().currentUser, ward.department.id) ? `<button class="primary-button" data-bed-cleaned="${h(bed.id)}">${h(t('Cleaning done'))}</button>` : ''}`, 'Ward plan');
}
// The link an NFC tag on this bed holds. Without Web NFC (Android Chrome) another NFC app writes it as a URL record.
const tagLink = (wardId, number) => bedTagLink(location.origin + location.pathname, wardId, number);
const bedTag = (wardId, number) => `<p class="small muted bed-tag">${h(t('NFC bed tag'))}: <code>${h(tagLink(wardId, number))}</code></p><p class="small" id="bed-tag-status" role="status"></p>`;
async function writeBedTag(button) {
  const status = app.dialog.querySelector('#bed-tag-status');
  button.disabled = true;
  status.textContent = t('Hold the tag to the back of the phone.');
  try {
    await new NDEFReader().write({ records: [{ recordType: 'url', data: button.dataset.bedTag }] });
    status.textContent = t('Bed tag written.');
  } catch { status.textContent = t('The tag could not be written. Check that NFC is on and try again.'); }
  finally { button.disabled = false; }
}
const percentField = (id, label, value) => field(label, `<input ${decimalInput} id="${id}" aria-label="${h(t(label))}" min="0" max="100" value="${h(decimalText(value))}" required/>`);
// A room of the plan being edited, or a new one when index is past the last room.
function showRoom(wardId, index) {
  const rooms = wardRooms(wardId), room = rooms[index] || { label: '', kind: 'patient', x: 40, y: 40, w: 20, h: 20 }, ward = inpatientWards().find(item => item.id === wardId);
  const form = `<form id="room-form" class="stack" data-ward="${h(wardId)}" data-index="${h(index)}">${field('Room name', `<input id="room-name" aria-label="${h(t('Room name'))}" maxlength="40" value="${h(room.label ? t(room.label) : '')}"/>`)}${field('Room type', select('room-kind', 'Room type', roomKinds.map(kind => [kind, h(t(roomKindLabels[kind]))]), room.kind))}<div class="field-grid">${percentField('room-x', 'From the left (%)', room.x)}${percentField('room-y', 'From the top (%)', room.y)}${percentField('room-w', 'Width (%)', room.w)}${percentField('room-h', 'Height (%)', room.h)}</div>${errorBox()}</form>`;
  app.openDialog(index < rooms.length ? 'Room' : 'Add room', `<p><strong>${r(ward?.label || wardId)}</strong></p>${form}`, footer('room-form', 'Save room', index < rooms.length ? `<button class="secondary-button" data-room-remove="${h(`${wardId}|${index}`)}">${h(t('Remove room'))}</button>` : ''), 'Ward plan');
}
function showNewBed(wardId) {
  const ward = inpatientWards().find(item => item.id === wardId);
  app.openDialog('Add bed', `<form id="bed-new-form" class="stack" data-ward="${h(wardId)}"><p><strong>${r(ward?.label || wardId)}</strong></p><label class="row"><input type="checkbox" id="bed-temporary"/>${h(t('Temporary bed'))}</label>${field('Bed name', `<input id="bed-name" aria-label="${h(t('Bed name'))}" maxlength="8" required/>`)}<p class="small muted">${h(t('Name a bed after its room: 12 in a single room, 4-1 and 4-2 in a shared room, INT-1 in the intensive care room. A bed is renamed while it is free.'))}</p><div class="field-grid">${percentField('bed-x', 'From the left (%)', 50)}${percentField('bed-y', 'From the top (%)', 50)}</div>${errorBox()}</form>`, footer('bed-new-form', 'Add bed'), 'Ward plan');
}
const mayPlace = () => state().role === 'clinician' && canPlacePatient(state().currentUser);
const awaitingBed = (ward, beds) => wardRecords().filter(({ patient }) => patient.location?.setting === 'Inpatient' && patient.location.ward === ward.label && !beds.some(item => item.patient?.id === patient.id) && !hiddenPatient(patient.id, ward.id));
function showChooseBed(wardId, patientId) {
  const ward = inpatientWards().find(item => item.id === wardId), record = wardRecords().find(item => item.patient.id === patientId);
  if (!ward || !record || !mayPlace() || hiddenPatient(patientId, wardId)) return;
  const patient = record.patient, plan = planFor(record, plans());
  const capacity = state().capacity?.wards.find(item => item.wardId === wardId);
  const protectedBeds = capacity && !canManageBeds(state().currentUser, ward.department.id)
    ? effectiveRows(capacity.plan).filter(item => item.departmentId !== treatingId(record)).flatMap(item => item.protectedBeds) : [];
  const free = getWardBeds(ward.id, wardRecords(), state().bedStatuses).filter(bed => {
    if (bed.patient || bed.status !== 'Available' || protectedBeds.includes(bed.number)) return false;
    const booking = bedBooking(ward, bed);
    if (booking && (booking.patientId !== patientId || booking.expectedAt && !booking.newborn)) return false;
    return !config() || !bedRestriction(profileOfBed(bedLabel(ward.label, bed.number), config()), patient, plan);
  });
  const warning = isolationWarning(patient.id), beds = getWardBeds(ward.id, wardRecords(), state().bedStatuses);
  const cohort = bed => cohortAgent(patient.id, bed.number, beds);
  const options = free.map(bed => [bed.number, h(recordText(bed.label) + (isolationBed(ward.label, bed.number) ? ' · ' + t('Isolation room') : '') + cohortText(cohort(bed)))]);
  // An isolation room or a cohort bed suits an isolated patient, so the warning hides while one is chosen.
  const suitable = free.filter(bed => isolationBed(ward.label, bed.number) || cohort(bed)).map(bed => bed.number);
  const preferred = warning && (free.find(bed => isolationBed(ward.label, bed.number)) || free.find(cohort));
  if (warning && !preferred) options.unshift(['', h(t('Choose bed'))]);
  app.openDialog('Choose bed', `<form id="bed-choose-form" class="stack" data-ward="${h(ward.label)}" data-patient="${h(patient.id)}">
    <p><strong>${h(patient.name)}</strong> · ${r(ward.label)}${plan?.profile ? ' · ' + r(plan.profile) : ''}</p>
    ${warning ? `<p class="feedback error" role="alert" id="bed-isolation-warning" data-suitable="${h(suitable.join(' '))}" ${preferred ? 'hidden' : ''}>${h(warning)}</p>` : ''}
    ${free.length ? field('Bed', select('bed-assign-bed', 'Bed', options, preferred?.number, 'required')) + nursePicker() : `<p class="empty">${h(t('No suitable bed is available on this ward.'))}</p>`}
    ${errorBox()}</form>`, free.length ? footer('bed-choose-form', 'Place patient') : '', 'Ward plan');
}
// Required bed profile and planned discharge time of the patient's current stay.
// SIM16 decision 1: ward staff plan the whole stay; the social worker sets only the destination and receiving institution.
const fullPlan = () => ['doctor', 'resident', 'nurse'].includes(state().currentUser?.role) && canRegister(state().currentUser);
export function bedPlanButton() {
  const record = app?.record?.();
  if (!record || state().role !== 'clinician' || !(fullPlan() || allows(state().currentUser, 'planPlacement')) || !planEncounter(record)) return '';
  const plan = planFor(record, plans());
  const transfer = plan?.transfer?.from === record.patient.location.ward ? plan.transfer : null;
  return menuItem(transfer ? 'Planned discharge and transfer' : 'Planned discharge', 'data-bed-plan', { glyph: 'edit', state: [plan?.plannedDischarge ? app.stamp(plan.plannedDischarge) : t('Not recorded'), plan?.destination && recordText(plan.destination), transfer && `${recordText(transfer.ward)} ${app.stamp(transfer.at)}`].filter(Boolean).join(' · ') });
}
const planEncounter = record => activeEncounter(record, 'Inpatient') || (record.patient.location.setting === 'Inpatient' ? record.encounters.find(item => item.id === (record.patient.encounterId || 'current')) : null);
function showPlan() {
  const record = app.record(), encounter = planEncounter(record), plan = planFor(record, plans());
  // SIM12 4W10: the one planned discharge of the stay, named the same wherever it is shown or edited.
  const transfer = plan?.transfer?.from === record.patient.location.ward ? plan.transfer : null;
  const wards = inpatientWards().filter(ward => ward.label !== record.patient.location.ward && hasBeds(ward.id));
  const target = searchableSelect('bed-transfer-ward', 'Receiving ward', [['', '—'], ...wards.map(ward => [ward.label, r(ward.label)])], transfer?.ward || '');
  // A ward user whose planPlacement right was removed sees the destination without changing it.
  const full = fullPlan(), place = !allows(state().currentUser, 'planPlacement') ? (plan?.destination ? `<p>${h(t('Destination'))}: ${r(plan.destination)}${plan.receiving ? ` · ${h(plan.receiving)}` : ''}</p>` : '') : `<div class="field-grid">${field('Destination', select('bed-plan-destination', 'Destination', [['', h(t('Not set'))], ...plannedDestinations.map(item => [item, r(item)])], plan?.destination || ''))}<div id="bed-plan-receiving" ${receivingDestinations.includes(plan?.destination) ? '' : 'hidden'}>${field('Receiving institution and unit', `<input id="bed-plan-receiving-name" maxlength="160" autocomplete="off" value="${h(plan?.receiving || '')}"/>`)}</div></div>`;
  const body = full ? `${app.timeField('bed-plan-discharge', 'Planned discharge', plan?.plannedDischarge || null)}<p class="small muted">${h(t('The bed shows as free from the planned discharge in the bed calendar and can be booked from that day.'))}</p>${place}${field('Receiving ward', target)}${app.timeField('bed-transfer-time', 'Planned transfer', transfer?.at || null)}${field('Required bed profile', searchableSelect('bed-plan-profile', 'Required bed profile', [['', h(t('No requirement'))], ...config().bedProfiles.map(item => [item.label, r(item.label)])], plan?.profile || ''))}`
    : `<p>${h(t('Planned discharge'))}: ${plan?.plannedDischarge ? app.stamp(plan.plannedDischarge) : h(t('Not recorded'))}</p>${place}`;
  // The nurse or ward assistant books the departure transport from here once the destination is known.
  const transport = allows(state().currentUser, 'bookTransport') ? `<button type="button" class="secondary-button" data-transport-calendar>${h(t('Book transport'))}</button>` : '';
  app.openDialog('Planned discharge', `<form id="bed-plan-form" class="stack" data-encounter="${h(encounter.id)}">${app.patientIdentity()}${body}${errorBox()}</form>`, footer('bed-plan-form', 'Save', transport), 'Bed management');
}
function save(form) {
  const value = id => inputValue(app.dialog.querySelector('#' + id)).trim();
  if (form.id === 'bed-assign-form' || form.id === 'bed-choose-form') {
    const patientId = form.dataset.patient || value('bed-assign-patient'), nurseId = app.dialog.querySelector('#bed-nurse') ? value('bed-nurse') : '';
    // shortcut: the nurse is assigned by a second request after the move; a refused care-team change leaves the bed placed.
    const assign = () => { const care = assignmentFor(patientId, state().assignments || []); if (nurseId && !care.staffIds.includes(nurseId)) put(`patients/${encodeURIComponent(patientId)}/care-team`, { teamIds: care.teamIds, staffIds: [...care.staffIds, nurseId] }, 'Care team updated.'); };
    return app.saveChange(`patients/${encodeURIComponent(patientId)}/details/location`, { value: { setting: 'Inpatient', ward: form.dataset.ward, bed: value('bed-assign-bed') } }, 'Patient moved.', { method: 'PUT', errorId: 'dialog-error', afterSave: assign });
  }
  if (form.id === 'room-form') {
    const rooms = wardRooms(form.dataset.ward), index = Number(form.dataset.index), original = rooms[index]?.label || '';
    // A sample room name shown translated stays as saved unless it was edited.
    const label = value('room-name') === (original && t(original)) ? original : value('room-name');
    const room = { label, kind: value('room-kind'), x: decimal(value('room-x')), y: decimal(value('room-y')), w: decimal(value('room-w')), h: decimal(value('room-h')) };
    return app.saveChange(`wards/${encodeURIComponent(form.dataset.ward)}/rooms`, { rooms: index < rooms.length ? rooms.map((item, position) => position === index ? room : item) : [...rooms, room], before: rooms }, 'Plan saved.', { method: 'PUT', errorId: 'dialog-error' });
  }
  if (form.id === 'bed-new-form') return app.saveChange(`wards/${encodeURIComponent(form.dataset.ward)}/beds`, { temporary: app.dialog.querySelector('#bed-temporary').checked, number: value('bed-name'), x: decimal(value('bed-x')), y: decimal(value('bed-y')) }, 'Bed added.', { errorId: 'dialog-error' });
  if (form.id === 'bed-place-form') return app.saveChange(`beds/${encodeURIComponent(form.dataset.bed)}/layout`, { number: value('bed-name'), x: decimal(value('bed-x')), y: decimal(value('bed-y')), ...(app.dialog.querySelector('#bed-status') ? { status: value('bed-status') } : {}) }, 'Bed saved.', { method: 'PUT', errorId: 'dialog-error' });
  if (form.id === 'bed-book-form') {
    let expectedAt;
    try { if (form.querySelector('#bed-expected')) expectedAt = app.readInputTime('#bed-expected'); }
    catch (error) { return showError(error.message); }
    if (!expectedAt && form.querySelector('#bed-expected')) return showError(t('Choose a future arrival on the booking date in NICU or the postnatal ward.'));
    return app.saveChange('bed-bookings', { departmentId: form.querySelector('#treating-unit')?.value, patientId: value('bed-patient'), ward: form.dataset.ward, bed: form.dataset.bed, from: expectedAt ? tallinnDate(expectedAt) : value('bed-from'), ...(expectedAt ? { expectedAt } : {}), nights: Number(value('bed-nights')), reason: value('bed-reason') }, 'Bed booked.', { errorId: 'dialog-error' });
  }
  if (form.id === 'bed-cancel-form') return app.saveChange(`bed-bookings/${encodeURIComponent(form.dataset.booking)}/cancel`, { expectedVersion: Number(form.dataset.version), reason: value('bed-cancel-reason') }, 'Booking cancelled.', { errorId: 'dialog-error' });
  const destination = form.querySelector('#bed-plan-destination') ? value('bed-plan-destination') || null : undefined, receiving = receivingDestinations.includes(destination) ? value('bed-plan-receiving-name') || null : destination === undefined ? undefined : null;
  if (!form.querySelector('#bed-plan-discharge')) return app.saveChange(`patients/${encodeURIComponent(state().patientId)}/bed-plan`, { encounterId: form.dataset.encounter, destination, receiving }, 'Planned discharge saved.', { method: 'PUT', errorId: 'dialog-error' });
  let planned, transferAt;
  try { planned = app.readInputTime('#bed-plan-discharge'); transferAt = app.readInputTime('#bed-transfer-time'); } catch (error) { return showError(error.message); }
  app.saveChange(`patients/${encodeURIComponent(state().patientId)}/bed-plan`, { encounterId: form.dataset.encounter, profile: value('bed-plan-profile') || null, plannedDischarge: planned || null, transferWard: value('bed-transfer-ward') || null, transferAt: transferAt || null, destination, receiving }, 'Planned discharge saved.', { method: 'PUT', errorId: 'dialog-error' });
}

// Saves made by dragging on the plan: there is no dialog to show an error in.
async function put(path, body, message, method = 'PUT') {
  try { app.applyWorkspace(await app.api(path, body, method)); app.feedback(message); }
  catch (error) { app.feedback(error.message, true); }
  app.render();
}
// A bed centre in percent: the nearest snap line within reach (`at` is the centre it gives, `guide` where its guide line is
// drawn), otherwise the nearest half percent inside the plan.
export function snapPosition(value, lines, reach) {
  const near = lines.reduce((best, line) => !best || Math.abs(line.at - value) < Math.abs(best.at - value) ? line : best, null);
  const inside = at => Math.min(100, Math.max(0, at));
  return near && Math.abs(near.at - value) <= reach ? { value: inside(Math.round(near.at * 10) / 10), guide: near.guide } : { value: inside(Math.round(value * 2) / 2) };
}
// Snap lines along one axis: other beds' centres, and a bed edge 4 px inside or outside each wall of a walled room.
function snapLines(plan, tile, axis, box, size) {
  const [start, length] = axis === 'x' ? ['left', 'width'] : ['top', 'height'], scale = 100 / box[length];
  const beds = [...plan.querySelectorAll('[data-bed-place]')].filter(item => item !== tile).map(item => parseFloat(item.style[start])).map(at => ({ at, guide: at }));
  const offset = (size / 2 + 4) * scale, walls = [...plan.querySelectorAll('.floor-room:not(.corridor)')].flatMap(room => [parseFloat(room.style[start]), parseFloat(room.style[start]) + parseFloat(room.style[length])]);
  return [...beds, ...walls.flatMap(wall => [{ at: wall + offset, guide: wall }, { at: wall - offset, guide: wall }])];
}
// Snap lines for a room's left or top side (`size` its width or height in pixels), or for its far side while resizing
// (`size` null): the sides of the other rooms and of the plan.
function roomLines(plan, tile, axis, box, size) {
  const [start, length] = axis === 'x' ? ['left', 'width'] : ['top', 'height'];
  const edges = [0, 100, ...[...plan.querySelectorAll('[data-room]')].filter(item => item !== tile).flatMap(room => [parseFloat(room.style[start]), parseFloat(room.style[start]) + parseFloat(room.style[length])])];
  return edges.flatMap(edge => size === null ? [{ at: edge, guide: edge }] : [{ at: edge, guide: edge }, { at: edge - size * 100 / box[length], guide: edge }]);
}
// The tile a drag ended on (a bed id, or ward|index of a room): the click that ends the drag does not open it.
let dragged = null;
const moveToBed = (patientId, ward, bed) => put(`patients/${encodeURIComponent(patientId)}/details/location`, { value: { setting: 'Inpatient', ward, bed } }, 'Patient moved.');
export function installBeds(context) {
  app = context;
  const click = event => {
    if (handleCalendarNavigation(event, 'bed-calendar', ({ date }) => { state().bedCalendarStart = date; app.render(); })) return;
    const target = event.target.closest('[data-reserve-newborn], [data-bed-book], [data-bed-booking], [data-bed-cancel], [data-bed-admit], [data-bed-plan], [data-bed-ward], [data-bed-info], [data-bed-cleaned], [data-plan-edit], [data-bed-choose], [data-room], [data-room-add], [data-room-remove], [data-bed-add], [data-bed-remove], [data-bed-tag]');
    if (!target) return;
    const data = target.dataset;
    if (data.bedTag) return writeBedTag(target);
    if (data.reserveNewborn) return showBook(data.reserveNewborn, today(), true);
    if (data.bedBook) return showBook(data.bedBook, data.bedFrom);
    if ((data.bedInfo || data.room) && (data.bedInfo || data.room) === dragged) { dragged = null; return; }
    if (data.bedInfo) return showBed(data.bedInfo);
    if (data.room) return showRoom(...data.room.split('|'));
    if (data.roomAdd) return showRoom(data.roomAdd, wardRooms(data.roomAdd).length);
    if (data.roomRemove) { if (!confirm(t('Remove this room from the plan? Beds in it stay where they are.'))) return; const [wardId, index] = data.roomRemove.split('|'), rooms = wardRooms(wardId); return app.saveChange(`wards/${encodeURIComponent(wardId)}/rooms`, { rooms: rooms.filter((item, position) => position !== Number(index)), before: rooms }, 'Room removed.', { method: 'PUT', errorId: 'dialog-error' }); }
    if (data.bedAdd) return showNewBed(data.bedAdd);
    if (data.bedRemove) return confirm(t('Remove this bed from the plan?')) && app.saveChange(`beds/${encodeURIComponent(data.bedRemove)}/remove`, {}, 'Bed removed.', { errorId: 'dialog-error' });
    if (data.bedChoose) return showChooseBed(...data.bedChoose.split('|'));
    if (data.bedCleaned) return app.saveChange(`beds/${encodeURIComponent(data.bedCleaned)}`, { status: 'Available' }, 'Bed is ready for admission.', { method: 'PUT', errorId: 'dialog-error' });
    if (target.hasAttribute('data-plan-edit')) {
      state().planEdit = !state().planEdit;
      app.render();
      if (state().planEdit) app.root.querySelector('[data-plan-edit]')?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (data.bedBooking) return showBooking(data.bedBooking);
    if (data.bedCancel) return showCancelBooking(data.bedCancel);
    if (data.bedAdmit) {
      const item = bookings().find(entry => entry.id === data.bedAdmit);
      return app.saveChange(`bed-bookings/${encodeURIComponent(item.id)}/admit`, { expectedVersion: item.version }, 'Patient admitted.', { errorId: 'dialog-error' });
    }
    if (target.hasAttribute('data-bed-plan')) return showPlan();
    if (data.bedWard) { [state().departmentId, state().wardId] = data.bedWard.split('|'); state().wardMode = 'map'; return app.render(); }
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('change', event => {
    const warning = event.target.id === 'bed-assign-bed' && app.dialog.querySelector('#bed-isolation-warning');
    if (warning) warning.hidden = warning.dataset.suitable.split(' ').includes(event.target.value);
    if (event.target.id === 'bed-plan-destination') app.dialog.querySelector('#bed-plan-receiving').hidden = !receivingDestinations.includes(event.target.value);
  });
  app.dialog.addEventListener('submit', event => { if (['bed-book-form', 'bed-plan-form', 'bed-place-form', 'bed-cancel-form', 'bed-assign-form', 'bed-choose-form', 'room-form', 'bed-new-form'].includes(event.target.id)) { event.preventDefault(); save(event.target); } });
  app.root.addEventListener('change', event => {
    if (handleCalendarNavigation(event, 'bed-calendar', ({ date }) => { state().bedCalendarStart = date; app.render(); })) return;
    const key = { 'bed-filter-status': 'status', 'bed-filter-profile': 'profile', 'bed-filter-sort': 'sort' }[event.target.id];
    if (key) { state().bedFilter = { ...state().bedFilter, [key]: event.target.value }; app.render(); }
  });
  // Drag an occupied bed tile onto an available bed: the same location change as in Patient details.
  app.root.addEventListener('dragstart', event => {
    const tile = event.target.closest?.('[data-bed-drag]');
    if (tile) event.dataTransfer.setData('text/plain', tile.dataset.bedDrag);
  });
  app.root.addEventListener('dragover', event => { if (event.target.closest?.('[data-bed-drop]')) event.preventDefault(); });
  app.root.addEventListener('drop', event => {
    const zone = event.target.closest?.('[data-bed-drop]'), patientId = event.dataTransfer.getData('text/plain');
    if (!zone || !patientId) return;
    event.preventDefault();
    const ward = inpatientWards().find(item => zone.dataset.bedDrop.startsWith(item.id + '-'));
    moveToBed(patientId, ward.label, zone.dataset.bedDrop.slice(ward.id.length + 1));
  });
  // Moving a bed or a room, or resizing a room by its corner, on a plan being edited: the tile follows the pointer from where
  // it was grabbed and snaps to nearby beds and walls.
  let moving = null;
  app.root.addEventListener('pointerdown', event => {
    const plan = event.target.closest?.('.floor-plan.editing'), tile = event.button === 0 && plan && event.target.closest('[data-bed-place], [data-room]');
    dragged = null;
    if (!tile) return;
    // Positions are percent of the plan inside its border.
    const rect = tile.getBoundingClientRect(), outer = plan.getBoundingClientRect(), box = { left: outer.left + plan.clientLeft, top: outer.top + plan.clientTop, width: plan.clientWidth, height: plan.clientHeight }, room = Boolean(tile.dataset.room), resize = Boolean(event.target.closest('.room-resize'));
    // Where the pointer holds the tile: a bed by its centre, a room by its top left corner, or its bottom right corner when resizing.
    const [anchorX, anchorY] = !room ? [rect.left + rect.width / 2, rect.top + rect.height / 2] : resize ? [rect.right, rect.bottom] : [rect.left, rect.top];
    const start = { x: 'left', y: 'top' }, length = { x: 'width', y: 'height' }, own = axis => parseFloat(tile.style[start[axis]]) + (resize ? parseFloat(tile.style[length[axis]]) : 0);
    // The tile's own row and column come first, so a sideways drag never shifts it up or down (and the other way round).
    const lines = axis => [{ at: own(axis) }, ...room ? roomLines(plan, tile, axis, box, resize ? null : axis === 'x' ? rect.width : rect.height) : snapLines(plan, tile, axis, box, axis === 'x' ? rect.width : rect.height)];
    moving = { tile, plan, box, room, resize, dx: event.clientX - anchorX, dy: event.clientY - anchorY, startX: event.clientX, startY: event.clientY, lines: { x: lines('x'), y: lines('y') }, size: { w: parseFloat(tile.style.width), h: parseFloat(tile.style.height) } };
    tile.setPointerCapture(event.pointerId);
  });
  app.root.addEventListener('pointermove', event => {
    if (!moving || (!moving.at && Math.hypot(event.clientX - moving.startX, event.clientY - moving.startY) < 4)) return;
    const { tile, plan, box, dx, dy, room, resize, size } = moving;
    const x = snapPosition((event.clientX - dx - box.left) / box.width * 100, moving.lines.x, 6 / box.width * 100);
    const y = snapPosition((event.clientY - dy - box.top) / box.height * 100, moving.lines.y, 6 / box.height * 100);
    const left = parseFloat(tile.style.left), top = parseFloat(tile.style.top), tenth = value => Math.round(value * 10) / 10;
    moving.at = resize ? { w: tenth(Math.max(1, x.value - left)), h: tenth(Math.max(1, y.value - top)) }
      : room ? { x: Math.min(x.value, tenth(100 - size.w)), y: Math.min(y.value, tenth(100 - size.h)) } : { x: x.value, y: y.value };
    tile.classList.add('moving');
    Object.assign(tile.style, resize ? { width: moving.at.w + '%', height: moving.at.h + '%' } : { left: moving.at.x + '%', top: moving.at.y + '%' });
    for (const [axis, snap] of [['x', x], ['y', y]]) {
      const guide = plan.querySelector(`.plan-guide.${axis}`) || plan.appendChild(Object.assign(document.createElement('div'), { className: `plan-guide ${axis}` }));
      guide.hidden = snap.guide === undefined;
      guide.style[axis === 'x' ? 'left' : 'top'] = snap.guide + '%';
    }
  });
  const stop = save => {
    if (!moving) return;
    const { tile, at, room } = moving;
    moving = null;
    if (!at) return;
    dragged = tile.dataset.bedPlace || tile.dataset.room;
    if (!save) return app.render();
    if (!room) return put(`beds/${encodeURIComponent(dragged)}/layout`, { number: dragged.slice(wardOfBed(dragged).id.length + 1), ...at }, 'Bed saved.');
    const [wardId, index] = dragged.split('|'), rooms = wardRooms(wardId);
    put(`wards/${encodeURIComponent(wardId)}/rooms`, { rooms: rooms.map((item, position) => position === Number(index) ? { ...item, ...at } : item), before: rooms }, 'Plan saved.');
  };
  app.root.addEventListener('pointerup', () => stop(true));
  app.root.addEventListener('pointercancel', () => stop(false));
}
