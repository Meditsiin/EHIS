import { t, recordText } from './i18n.js';
import { getDemoNow, consciousnessLevels, respiratoryEfforts, oxygenDevices, newsApplies } from './model.js';
import { staff, isAdmin } from './care-teams.js';
import { allows, canAssignPatientTask } from './permissions.js';
import { canWrite as canWriteSpecialty } from './specialties.js';
import { bedDepartments, emergencyAreas, emergencyAreaFor, wardHeading } from './wards.js';
import { canRegister, canAdmit, dischargeWarnings, hasRecordedDeath, showRegister, activeEncounter, unknownName } from './adt.js';
import { criticalFlag } from './lab-results.js';
import { limitsLabel, limitsDecision, searchTerms } from './patient-case.js';
import { textMatches } from './search.js';
import { documentTemplate } from './documents.js';
import { patientOrders } from './orders.js';
import { addButton, h, r, field, scanField, select, searchableSelect, footer, errorBox, showError, decimal, decimalInput } from './views.js';
import { patientPicker } from './patient-search.js';
import { staffPicker, setStaffPickerValues } from './staff-search.js';
import { showNew as showLeaflet } from './forms.js';
import { serviceField } from './bed-capacity-view.js';
import { isolationWarning, bedField, refreshBedField } from './beds.js';
import { enabledScores, recordedScore } from './scores.js';

// Emergency department (W7), shared by the browser and the API: tracking board, triage, waiting area and departure.
export const edStatuses = ['Expected', 'Waiting for triage', 'Waiting for doctor', 'In treatment', 'Awaiting results', 'Ready for disposition'];
export const arrivalModes = ['Self-presented', 'Ambulance', 'Referred'];
// Patient characteristics shown on the board; "Unknown" comes from the temporary identity itself.
export const edFlags = ['Foreigner', 'Infection risk', 'Intoxicated', 'Police escort', 'Self-harm risk', 'Major incident'];
// R6: administrators add characteristics in the organisation settings.
export const flagsFor = settings => [...edFlags, ...(settings?.edExtraFlags || [])];
// Case type: the level of care the patient needs while in the department.
export const careLevels = ['Ambulatory', 'General', 'Intensive'];
// 'General' alone translates as general anaesthesia; the ER case type has its own key.
const caseType = item => t(item === 'General' ? 'General ward care' : item);
export const dispositions = ['Home', 'Admitted to ward', 'Other hospital', 'Left without being seen', 'Deceased'];
// Five colour categories; every triage system maps its levels onto them. minutes: target time to a doctor.
export const triageColours = ['red', 'orange', 'yellow', 'green', 'blue'];
export const triageSystems = [
  { id: 'mts', label: 'Manchester Triage System', levels: [[1, 'Immediate', 'red', 0], [2, 'Very urgent', 'orange', 10], [3, 'Urgent', 'yellow', 60], [4, 'Standard', 'green', 120], [5, 'Non-urgent', 'blue', 240]] },
  { id: 'esi', label: 'Emergency Severity Index', levels: [[1, 'ESI 1 · Resuscitation', 'red', 0], [2, 'ESI 2 · Emergent', 'orange', 10], [3, 'ESI 3 · Urgent', 'yellow', 30], [4, 'ESI 4 · Less urgent', 'green', 60], [5, 'ESI 5 · Non-urgent', 'blue', 120]] },
  { id: 'paediatric', label: 'Paediatric triage', levels: [[1, 'Resuscitation', 'red', 0], [2, 'Emergent', 'orange', 15], [3, 'Urgent', 'yellow', 30], [4, 'Less urgent', 'green', 60], [5, 'Non-urgent', 'blue', 120]] },
  { id: 'obstetric', label: 'Obstetric triage', levels: [[1, 'Immediate', 'red', 0], [2, 'Very urgent', 'orange', 15], [3, 'Urgent', 'yellow', 60], [4, 'Routine', 'green', 240]] },
].map(system => ({ ...system, levels: system.levels.map(([level, label, colour, minutes]) => ({ level, label, colour, minutes })) }));
// R6: a small labelled demo set of presentations and discriminators that propose a Manchester category for the nurse to confirm.
// The licensed MTS flowcharts would replace it.
export const mtsDemoPresentations = [
  { label: 'Chest pain', discriminators: [['Airway compromise or shock', 1], ['Cardiac-type pain', 2], ['Severe pain', 2], ['Moderate pain', 3], ['Recent mild pain', 4]] },
  { label: 'Shortness of breath', discriminators: [['Inadequate breathing', 1], ['Low oxygen saturation', 2], ['Unable to talk in sentences', 2], ['Wheeze without distress', 3], ['Recent problem', 4]] },
  { label: 'Abdominal pain', discriminators: [['Signs of shock', 1], ['Severe pain', 2], ['Vomiting blood', 2], ['Moderate pain', 3], ['Recent mild pain', 4], ['Problem for over a week', 5]] },
  { label: 'Head injury', discriminators: [['Unresponsive', 1], ['Altered conscious level', 2], ['Vomiting since the injury', 3], ['Small cut or bruise', 4]] },
  { label: 'Limb problem', discriminators: [['Exsanguinating haemorrhage', 1], ['Pulseless limb', 2], ['Gross deformity', 3], ['Moderate pain', 3], ['Recent mild pain', 4], ['Old problem', 5]] },
  { label: 'Unwell adult', discriminators: [['Signs of shock', 1], ['Very hot (40 °C or more)', 2], ['Hot (38.5 °C or more)', 3], ['Recent problem', 4], ['Old problem', 5]] },
  { label: 'Overdose and poisoning', discriminators: [['Airway compromise, inadequate breathing or shock', 1], ['Altered conscious level', 2], ['High lethality', 2], ['Moderate lethality or risk of further self-harm', 3], ['Low lethality, no other problem', 4]] },
  { label: 'Self-harm', discriminators: [['Exsanguinating haemorrhage', 1], ['Altered conscious level', 2], ['High risk of further self-harm', 2], ['Moderate risk of further self-harm', 3], ['Recent problem', 4]] },
];
// Arrived patients should be triaged within this many minutes; organisation settings can change it and each level's time to a doctor.
export const triageTargetMinutes = 15;
export const doctorMinutesKey = (system, level) => `edDoctorMinutes-${system}-${level}`;

export const canWorkInEmergency = user => canRegister(user);
// SIM17: an emergency doctor, a department head or an administrator declares and stands down a major incident.
export const canDeclareMajorIncident = user => Boolean(user && ((user.edBedManager && canAdmit(user)) || user.headOf || isAdmin(user)));
// The red banner every signed-in member of staff sees while a major incident is declared.
// SIM17 ED-3: clinicians who may stand it down get the button on the banner; the support workspace does not.
export const majorIncidentBanner = (incident, stamp) => incident && !incident.endedAt ? `<div class="feedback error critical-banner major-incident-banner" role="alert"><span><strong>${h(t('Major incident declared'))}</strong> · ${h(stamp(incident.declaredAt))} · ${h(incident.declaredBy)} · ${h(incident.note)}</span>${app?.state.role === 'clinician' && canDeclareMajorIncident(app.state.currentUser) ? `<button class="secondary-button" data-ed-incident="stand-down">${h(t('Stand down major incident'))}</button>` : ''}</div>` : '';
// Doctors and residents decide where the patient goes; nurses may record that a patient left without being seen.
export const canDepart = (user, disposition) => canAdmit(user) || (disposition === 'Left without being seen' && canRegister(user));
// The demo wristband barcode carries the record number; a scanner types it like a keyboard.
export const wristbandCode = patient => patient.id;
// SIM16 0b: the personal code printed on the band is accepted too, as at medicine administration.
export const wristbandMatches = (patient, code) => typeof code === 'string' && Boolean(code.trim()) && [wristbandCode(patient), patient.personalCode].some(value => value && value.toUpperCase() === code.trim().toUpperCase());
const boardBeds = () => app?.state.edBeds || [];
const areaBays = area => [...area.bays, ...boardBeds().filter(bed => bed.area === area.id).map(bed => bed.id)];
const bayName = (bay, beds = boardBeds()) => beds.find(bed => bed.id === bay)?.name ?? bay;
export const bayArea = (bay, beds = boardBeds()) => emergencyAreaFor(bay, beds);
// English record text: "Majors · M2", or the waiting room.
export function bayLabel(bay, beds = boardBeds()) {
  if (!bay) return 'Waiting room';
  const area = bayArea(bay, beds);
  if (!area) return 'Unknown location';
  const name = bayName(bay, beds);
  return `${area.label} · ${name === bay ? bay : 'Temporary bed ' + name}`;
}
export const triageLevel = triage => triage ? triageSystems.find(system => system.id === triage.system)?.levels.find(item => item.level === triage.level) || null : null;
export const minutesSince = (from, to = getDemoNow()) => Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / 60000));

// The stored visit, or defaults for an emergency encounter opened elsewhere (W1 admission route).
export function emergencyVisit(record, encounter) {
  return record.emergency?.find(item => item.encounterId === encounter.id) || { patientId: record.patient.id, encounterId: encounter.id, number: null, status: 'Waiting for triage', arrivalMode: null, flags: [], careLevel: 'General', expectedAt: null, arrivedAt: encounter.start, calledAt: null, triage: null, doctorId: encounter.responsibleUserId ?? null, doctor: encounter.responsible ?? null, doctorAt: null, log: [], version: 0 };
}
// SIM12 1E5: the sending hospital's transfer or referral letter, recorded once at arrival. The visit shows it and the
// arrival notes (emergency, admission, nursing history) of this visit or the admission it led to start from it.
export const transferLetterFields = [['hospital', 'Sending hospital', 120], ['doctor', 'Sending doctor', 80], ['reason', 'Reason for transfer', 1000], ['treatment', 'Treatment before arrival', 1000], ['documents', 'Documents received', 300]];
const letterVisit = (record, encounterId) => (record.emergency || []).find(visit => visit.transferLetter && (visit.encounterId === encounterId || (visit.transfer?.admissionId === encounterId && !visit.transfer.cancelledAt)));
export const transferLetterOf = (record, encounterId) => letterVisit(record, encounterId)?.transferLetter || null;
// An ambulance arrival keeps the same fields under handover labels; a transfer by ambulance still names the sending hospital.
const ambulanceLabels = { hospital: 'Ambulance crew or sending hospital', doctor: 'Handed over by', reason: 'What happened, time and amount taken' };
const letterLabel = (key, label, ambulance) => (ambulance && ambulanceLabels[key]) || label;
export const transferLetterText = (letter, translate = text => text, ambulance = false) => letter ? `${translate(ambulance ? 'Ambulance handover' : 'Transfer letter')}:\n${transferLetterFields.filter(([key]) => letter[key]).map(([key, label]) => `${translate(letterLabel(key, label, ambulance))}: ${letter[key]}`).join('\n')}\n\n` : '';
const arrivalNoteKinds = ['emergency', 'admission', 'nursing-history'];
export const noteTemplate = (record, encounterId, kind, translate = text => text) => { const visit = letterVisit(record, encounterId); return (arrivalNoteKinds.includes(kind) ? transferLetterText(visit?.transferLetter, translate, visit?.arrivalMode === 'Ambulance') : '') + documentTemplate(kind, translate); };
// The letter fields of the arrival dialog; their labels follow the arrival mode.
const letterFields = (ambulance, expanded = ambulance) => `<details class="reversal-preview" ${expanded ? 'open' : ''}><summary data-letter-label="summary">${h(t(ambulance ? 'Ambulance handover (optional)' : 'Transfer or referral letter (optional)'))}</summary><p class="small muted">${h(t('Recorded once here: the visit shows it and the arrival and admission notes start from it.'))}</p><div class="field-grid">${transferLetterFields.map(([key, label, max]) => `<label class="field"><span data-letter-label="${key}">${h(t(letterLabel(key, label, ambulance)))}</span>${max > 120 ? `<textarea id="ed-letter-${key}" maxlength="${max}" rows="2"></textarea>` : `<input id="ed-letter-${key}" maxlength="${max}"/>`}</label>`).join('')}</div></details>`;
function relabelLetter(ambulance) {
  const panel = app.dialog.querySelector('[data-letter-label="summary"]').closest('details');
  if (ambulance || ![...panel.querySelectorAll('input,textarea')].some(input => input.value)) panel.open = ambulance;
  for (const span of app.dialog.querySelectorAll('[data-letter-label]')) {
    const key = span.dataset.letterLabel;
    span.textContent = t(key === 'summary' ? (ambulance ? 'Ambulance handover (optional)' : 'Transfer or referral letter (optional)') : letterLabel(key, transferLetterFields.find(([id]) => id === key)[1], ambulance));
  }
}
// Everyone with an active emergency visit, with the visit state.
export const emergencyPatients = records => records.flatMap(record => record.encounters.filter(item => item.type === 'Emergency' && item.status === 'Active').map(encounter => ({ record, encounter, visit: emergencyVisit(record, encounter) })));
// Waiting time since arrival and the current target: triage first, then the triage level's time to a doctor.
export function waitState(visit, settings = {}) {
  if (!visit.arrivedAt) return { minutes: null, target: null, overdue: false };
  const level = triageLevel(visit.triage), minutes = minutesSince(visit.arrivedAt);
  const target = !visit.triage ? settings?.edTriageMinutes ?? triageTargetMinutes : visit.doctorAt || visit.seenByDoctor || !level ? null : settings?.[doctorMinutesKey(visit.triage.system, level.level)] ?? level.minutes;
  return { minutes, target, overdue: target !== null && minutes > target };
}
// Board filters: area (a treatment area, or 'waiting' for patients without a bay), status, and 'mine' (doctor or nurse) or 'unassigned' (no doctor).
export function filterBoard(entries, { area = '', status = '', scope = '', query = '' } = {}, userId = null, settings = {}) {
  const search = query.trim().toLocaleLowerCase();
  return entries.filter(({ record, visit }) => {
    const bay = record.patient.location.bay ?? null;
    return (!area || (area === 'waiting' ? !bay : bayArea(bay)?.id === area)) && (!status || (status === 'overdue' ? waitState(visit, settings).overdue : visit.status === status))
      && (!scope || (scope === 'mine' ? [visit.doctorId, visit.nurseId].includes(userId) : !visit.doctorId && !visit.doctor))
      && (!search || textMatches([bayName(bay), ...(visit.ref ? [record.patient.name] : [...searchTerms(record), visit.number, visit.triage?.complaint, record.encounters?.find(item => item.id === visit.encounterId)?.reason])].filter(Boolean).flatMap(value => [value, recordText(value, 'en'), recordText(value, 'et')]), search));
  });
}
// Chart events from the visit log.
export const emergencyEvents = (visits, patientId) => visits.filter(item => item.patientId === patientId).flatMap(visit => visit.log.map((entry, index) => ({
  id: `ed-${visit.encounterId}-${index}`, patientId, encounterId: visit.encounterId, time: entry.time, type: 'encounter', label: entry.label, status: 'Done', detail: entry.detail,
})));

// ---- Browser: tracking board, waiting list and dialogs ----
// installEmergency receives the app helpers once; emergencyWorkspace returns HTML for app.js to place.
let app = null;
const keyOf = entry => `${entry.record.patient.id}|${entry.encounter.id}`;
const findEntry = key => emergencyPatients(app.records()).find(entry => keyOf(entry) === key);
const doctors = () => staff.filter(canAdmit);
const nurses = () => staff.filter(person => person.role === 'nurse');
const wardIdOf = label => bedDepartments().flatMap(item => item.wards).find(ward => ward.label === label)?.id;
// On admission the receiving ward's nurses come first, and the admitting doctor is the default only for their own ward.
export const wardNurses = label => { const id = wardIdOf(label); return nurses().toSorted((a, b) => (b.wardId === id) - (a.wardId === id)); };
export const wardDoctor = (user, label) => canAdmit(user) && user.wardId && user.wardId === wardIdOf(label) ? user.id : '';
// The board filters are remembered per user in this browser.
const filterKey = () => `ehr.edFilters.${app.state.currentUser?.id}`;
const boardFilters = () => { try { return JSON.parse(localStorage.getItem(filterKey())) || {}; } catch { return {}; } };
// Laboratory and imaging orders of this visit: awaited (not yet released) and ready (released).
function resultMarkers({ record, encounter }) {
  const state = app.state, items = patientOrders(record.patient.id, { records: [record], orders: state.orders.filter(item => item.patientId === record.patient.id), staffUpdates: state.staffUpdates, imagingOrders: state.imagingOrders.filter(item => item.patientId === record.patient.id) })
    .filter(item => ['laboratory', 'imaging'].includes(item.kind) && item.encounterId === encounter.id && item.status !== 'Cancelled');
  const released = items.filter(item => item.status === 'Released'), ready = released.length, awaited = items.length - ready;
  // Critical: a released laboratory value beyond the critical limits (or an AKI warning), or an imaging report flagged critical.
  const critical = released.filter(item => item.kind === 'laboratory' ? (state.labResults || []).some(row => row.orderId === item.id && row.patientId === record.patient.id && (row.aki || Object.entries(row.values || {}).some(([id, value]) => criticalFlag(id, value, row)))) : (state.imagingReports || []).some(row => row.imagingOrderId === item.id && row.critical)).length;
  return (awaited ? `<span class="badge amber" title="${h(items.filter(item => item.status !== 'Released').map(item => recordText(item.label)).join(', '))}">${h(t('Results awaited: {count}', { count: awaited }))}</span>` : '')
    + (ready ? `<span class="badge teal" title="${h(released.map(item => recordText(item.label)).join(', '))}">${h(t('Results ready: {count}', { count: ready }))}</span>` : '')
    + (critical ? `<span class="badge red">${h(t('Critical results: {count}', { count: critical }))}</span>` : '');
}
const wristbandRequired = () => (app.state.settings?.identificationCheck ?? 'required') === 'required';
// SIM17 ED-1: demo patients wear no band, so the hint names the code to type, as the ICU monitor link does.
export const wristbandField = patientId => wristbandRequired() ? `${scanField('ed-wristband', 'Wristband code', { placeholder: 'Scan, or type the record number or personal code', attributes: 'required' })}<p class="small muted">${h(t('Scan the wristband the patient is wearing; in this demo type the record number {id} or the personal code.', { id: patientId }))}</p>` : '';
// Units read the same in both languages.
const waitText = minutes => minutes === null ? '—' : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
function triageBadge(visit) {
  const level = triageLevel(visit.triage);
  return level ? `<span class="ed-triage triage-${level.colour}" title="${h(t(triageSystems.find(system => system.id === visit.triage.system).label))}">${r(level.label)}</span>` : `<span class="ed-triage triage-none">${h(t('Not triaged'))}</span>`;
}
// Keep triage and an outstanding screen on the patient's own row, never on a masked bed.
function triageAction(entry) {
  const { record, encounter, visit } = entry;
  if (visit.ref || visit.status === 'Expected' || !canWorkInEmergency(app.state.currentUser)) return '';
  const key = h(keyOf(entry));
  if (!visit.triage) return `<button class="text-button" data-ed-action="triage" data-ed-key="${key}">${h(t('Triage'))}</button>`;
  if (!visit.flags.includes('Self-harm risk')) return '';
  const screened = record.scores?.some(item => item.encounterId === encounter.id && item.scoreId === 'asq' && item.status === 'Recorded');
  const screen = !screened && canAssignPatientTask(app.state.currentUser) && !app.state.patientCase?.scores?.disabled?.includes('asq')
    ? `<button class="text-button" data-ed-action="asq" data-ed-key="${key}">${h(t('ASQ screen'))}</button>` : '';
  const active = record.specialties?.some(item => item.kind === 'observation' && item.status === 'Active');
  const observe = canWriteSpecialty('observation', app.state.currentUser)
    ? `<button class="text-button" data-ed-action="observe" data-ed-key="${key}">${active ? '' : app.icon('plus')}${h(t('Enhanced observation'))}</button>` : '';
  return screen + observe;
}
const characteristics = ({ record, visit }) => [record.patient.unknown ? 'Unknown' : null, visit.arrivalMode, ...visit.flags, visit.careLevel].filter(Boolean).map(item => `<span class="badge ${['Unknown', 'Intensive'].includes(item) ? 'amber' : 'neutral'}">${h(caseType(item))}</span>`).join('');
const locationOf = entry => entry.record.patient.location.bay ?? null;
// Anonymous rows are only for board layout and selection, never chart lookup.
function maskedLabel({ bay, status, ward, ref }) {
  const place = ward ? recordText(ward) : bay ? t('Bay {bay}', { bay: bayName(bay) }) : t(status === 'Expected' ? 'Expected' : 'Waiting room');
  return place + ' · ' + ref.slice(0, 6).toUpperCase();
}
function maskedLink(row) {
  const label = maskedLabel(row);
  return allows(app.state.currentUser, 'breakGlass')
    ? `<button class="source-link" data-ed-ref="${h(row.ref)}" aria-label="${h(t('Open {name} chart', { name: label }))}">${h(label)}</button>` : h(label);
}
function boardEntries() {
  const masked = (app.state.edOccupancy || []).filter(row => !row.ward).map(visit => ({
    visit, record: { patient: { name: maskedLabel(visit), location: { bay: visit.bay } } },
  }));
  return [...emergencyPatients(app.records()), ...masked];
}
// Board warnings: an immediate or very urgent patient still in the waiting room (E3), an isolated patient outside a side room (E2).
function bayAlerts(entry) {
  const bay = locationOf(entry), urgent = !bay && entry.visit.status !== 'Expected' && ['red', 'orange'].includes(triageLevel(entry.visit.triage)?.colour);
  const isolation = bayArea(bay)?.id !== 'isolation' && isolationWarning(entry.record.patient.id);
  return (urgent ? `<span class="badge red">${h(t('Needs a treatment bay now'))}</span>` : '') + (isolation ? `<span class="badge amber" title="${h(isolation)}">${h(t('Isolation: needs a side room'))}</span>` : '');
}
// Admitted from the department but without a ward bed yet: still physically here, so they stay on the board and in its count (E12, SIM12 1D31).
const boarders = records => records.filter(record => record.patient.location.setting === 'Inpatient' && !record.patient.location.bed && (record.emergency || []).some(visit => visit.transfer && !visit.transfer.cancelledAt && visit.transfer.admissionId === activeEncounter(record, 'Inpatient')?.id));
function boardersPanel(rows) {
  return rows.length ? `<section class="panel"><div class="panel-header"><h2>${h(t('Admitted, waiting for a ward bed'))} <span class="badge neutral">${rows.length}</span></h2></div><div class="table-scroll"><table><tbody>${rows.map(record => { if (record.ref) return `<tr><td>${maskedLink(record)}</td><td>${r(record.ward)}</td><td>${h(waitText(minutesSince(record.departedAt)))}</td></tr>`; const visit = record.emergency.findLast(item => item.transfer && !item.transfer.cancelledAt); return `<tr><td><button class="source-link" data-patient="${h(record.patient.id)}">${h(record.patient.name)}</button></td><td>${r(record.patient.location.ward)}</td><td>${h(t('Left the department {time}', { time: app.stamp(visit.departedAt) }))} · ${h(waitText(minutesSince(visit.departedAt)))}</td></tr>`; }).join('')}</tbody></table></div></section>` : '';
}

function tile(entry) {
  const { record, encounter, visit } = entry, wait = waitState(visit, app.state.settings), patient = record.patient;
  const time = visit.status === 'Expected' ? t('Expected {time}', { time: app.stamp(visit.expectedAt || encounter?.start) }) : waitText(wait.minutes);
  const link = visit.ref ? maskedLink(visit) : `<button class="source-link" data-patient="${h(patient.id)}" aria-label="${h(t('Open {name} chart', { name: patient.name }))}">${h(patient.name)}</button>`;
  const drag = visit.ref ? '' : `draggable="true" data-ed-drag="${h(keyOf(entry))}"`;
  const details = visit.ref ? '' : `<p class="small muted">${h(visit.triage?.complaint || encounter.reason)}</p>
    <div class="row wrap ed-flags">${bayAlerts(entry)}${characteristics(entry)}${resultMarkers(entry)}</div>
    <button class="text-button" data-ed-visit="${h(keyOf(entry))}" aria-label="${h(t('Manage visit of {name}', { name: patient.name }))}">${h(t('Manage visit'))}</button>`;
  return `<article class="ed-tile triage-${triageLevel(visit.triage)?.colour || 'none'} ${wait.overdue ? 'overdue' : ''}" ${drag}>
    <div class="spread">${link}<span class="ed-wait ${wait.overdue ? 'overdue' : ''}" title="${h(t('Waiting time'))}">${h(time)}${wait.overdue ? ` · ${h(t('Over target'))}` : ''}</span></div>
    <p class="small">${triageBadge(visit)} ${triageAction(entry)} ${h(t(visit.status))}${visit.doctor ? ` · ${h(visit.doctor)}` : ''}${visit.nurse ? ` · ${h(visit.nurse)}` : ''}${!visit.ref && limitsLabel(patient) ? ` <span class="badge red" title="${h(t('Treatment limitations'))}">${h([limitsLabel(patient), limitsDecision(patient)].filter(Boolean).join(' · '))}</span>` : ''}</p>
    ${details}
  </article>`;
}
function roomView(entries, shown, area) {
  const visible = id => !area || area === id;
  const present = shown.filter(entry => entry.visit.status !== 'Expected');
  const zone = (id, title, body, counter) => `<section class="ed-area" data-ed-drop="${id}" aria-label="${h(t(title))}"><div class="spread"><h3>${h(t(title))}</h3><span class="badge neutral">${h(counter)}</span></div>${body}</section>`;
  const waiting = present.filter(entry => !locationOf(entry));
  const expected = shown.filter(entry => entry.visit.status === 'Expected' && !locationOf(entry));
  const areas = emergencyAreas.filter(item => visible(item.id)).map(area => {
    const ids = areaBays(area);
    const bays = ids.map(bay => {
      const occupant = entries.find(entry => locationOf(entry) === bay);
      const bed = boardBeds().find(item => item.id === bay);
      const tag = bed ? `<span class="badge teal">${h(t('Temporary bed'))}</span>` : '';
      const remove = bed && !occupant && app.state.currentUser.edBedManager
        ? `<button class="text-button" data-ed-remove-bed="${h(bay)}" aria-label="${h(t('Remove bed {name}', { name: bed.name }))}">${h(t('Remove bed'))}</button>` : '';
      return `<div class="ed-bay ${occupant ? 'occupied' : ''}" data-ed-drop="${h(bay)}"><div class="ed-bay-label row wrap">${h(bed?.name ?? bay)}${tag}</div>${occupant ? (shown.includes(occupant) ? tile(occupant) : `<p class="small muted">${h(t('Occupied · hidden by the filter'))}</p>`) : `<div class="spread"><p class="small muted">${h(t('Free'))}</p>${remove}</div>`}</div>`;
    }).join('');
    const used = ids.filter(bay => entries.some(entry => locationOf(entry) === bay)).length;
    return zone(area.id, area.label, `<p class="small muted">${h(t('Case type'))}: ${h(caseType(area.level))}</p><div class="ed-bays">${bays}</div>`, `${used}/${ids.length}`);
  }).join('');
  const list = items => items.length ? `<div class="ed-bays">${items.map(tile).join('')}</div>` : `<p class="small muted">${h(t('No patients'))}</p>`;
  return `<p class="small muted">${h(t('Drag a patient to a bay or back to the waiting room, or use Manage visit.'))}</p><div class="ed-board">${visible('waiting') ? zone('waiting', 'Waiting room', list(waiting), String(waiting.length)) : ''}${areas}${visible('waiting') ? zone('expected', 'Expected arrivals', list(expected), String(expected.length)) : ''}</div>`;
}
const sorters = {
  name: entry => entry.record.patient.name.toLocaleLowerCase(),
  location: entry => bayLabel(locationOf(entry)),
  doctor: entry => entry.visit.doctor || '￿',
  priority: entry => triageLevel(entry.visit.triage) ? triageColours.indexOf(triageLevel(entry.visit.triage).colour) : triageColours.length,
  status: entry => edStatuses.indexOf(entry.visit.status),
  wait: entry => waitState(entry.visit, app.state.settings).minutes ?? -1,
};
function waitingList(entries) {
  const { key, direction } = app.state.edSort || { key: 'priority', direction: 1 };
  const compare = (a, b) => Number(a.visit.status === 'Expected') - Number(b.visit.status === 'Expected') || (sorters[key](a) < sorters[key](b) ? -1 : sorters[key](a) > sorters[key](b) ? 1 : 0) * direction || sorters.wait(b) - sorters.wait(a);
  const header = (id, label) => `<th aria-sort="${key === id ? (direction > 0 ? 'ascending' : 'descending') : 'none'}"><button class="ed-sort" data-ed-sort="${id}">${h(t(label))}${key === id ? (direction > 0 ? ' ↑' : ' ↓') : ''}</button></th>`;
  const rows = entries.toSorted(compare).map(entry => {
    const { record, visit } = entry, wait = waitState(visit, app.state.settings);
    const patient = record.patient, complaint = visit.ref ? '—' : visit.triage?.complaint || entry.encounter.reason;
    const identity = visit.ref ? maskedLink(visit) : `<button class="source-link" data-patient="${h(patient.id)}" aria-label="${h(t('Open {name} chart', { name: patient.name }))}">${h(patient.name)}</button><span class="ed-secondary">${h(visit.number || patient.id)} · ${h(t('{age} years · {sex}', { age: patient.age, sex: recordText(patient.sex) }))}</span>${limitsLabel(patient) ? `<span class="badge red">${h(limitsLabel(patient))}</span>` : ''}${visit.flags.length ? `<span class="ed-secondary">${visit.flags.map(r).join(' · ')}</span>` : ''}`;
    const flags = visit.ref ? '' : `<div class="row wrap ed-flags">${bayAlerts(entry)}${resultMarkers(entry)}</div>`;
    const manage = visit.ref ? '' : `<button class="text-button" data-ed-visit="${h(keyOf(entry))}" aria-label="${h(t('Manage visit of {name}', { name: patient.name }))}">${app.icon('edit')}</button>`;
    return `<tr class="${wait.overdue ? 'ed-overdue' : ''}">
      <td>${triageBadge(visit)} ${triageAction(entry)}</td><td class="ed-patient-cell">${identity}</td><td class="ed-complaint" title="${h(complaint)}">${h(complaint)}</td>
      <td>${h(t(visit.status))}${flags}</td><td>${r(bayLabel(locationOf(entry)))}</td>
      <td>${visit.doctor ? h(visit.doctor) : `<span class="muted">${h(t('Unassigned'))}</span>`}${visit.nurse ? `<span class="ed-secondary">${h(visit.nurse)}</span>` : ''}</td>
      <td class="ed-wait-cell"><span class="${wait.overdue ? 'ed-wait overdue' : ''}">${visit.status === 'Expected' ? h(app.time(visit.expectedAt || entry.encounter?.start)) : h(waitText(wait.minutes))}</span>${wait.overdue ? `<span class="ed-secondary ed-overdue-label">${h(t('Over target'))}</span>` : ''}</td><td>${manage}</td></tr>`;
  }).join('');
  return rows ? `<div class="table-scroll ed-queue"><table class="ed-list"><thead><tr>${header('priority', 'Priority')}${header('name', 'Patient')}<th>${h(t('Presenting complaint'))}</th>${header('status', 'Status')}${header('location', 'Location')}${header('doctor', 'Doctor / nurse')}${header('wait', 'Waiting time')}<th><span class="sr-only">${h(t('Action'))}</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="empty">${h(t('No patients match these filters.'))}</p>`;
}
// Mock of the waiting-room screen: called patients by visit number, never by name.
function callDisplay(entries) {
  const called = entries.filter(entry => entry.visit.calledAt).toSorted((a, b) => Date.parse(b.visit.calledAt) - Date.parse(a.visit.calledAt)).slice(0, 5);
  return `<details class="panel ed-display"><summary>${h(t('Waiting-room display'))}</summary><div class="panel-body">${called.length ? `<ul class="ed-calls">${called.map(entry => `<li><strong>${h(entry.visit.number || entry.record.patient.id)}</strong> → ${r(bayLabel(locationOf(entry)))} <span class="muted small">${h(app.stamp(entry.visit.calledAt))}</span></li>`).join('')}</ul>` : `<p class="small muted">${h(t('No patients have been called in.'))}</p>`}</div></details>`;
}

export function emergencyWorkspace() {
  const entries = boardEntries(), user = app.state.currentUser, mode = app.state.edMode || boardFilters().mode || 'list';
  const waitingForBed = [...boarders(app.records()), ...(app.state.edOccupancy || []).filter(row => row.ward)];
  const count = status => entries.filter(entry => entry.visit.status === status).length;
  const metrics = [...edStatuses.map(status => [status, count(status), status]), ['Over target', entries.filter(entry => waitState(entry.visit, app.state.settings).overdue).length, 'overdue']].filter(([, value]) => value > 0);
  const temporary = user?.edBedManager ? addButton('Temporary bed', 'data-ed-add-bed') : '';
  const incident = app.state.majorIncident && !app.state.majorIncident.endedAt;
  const declare = canDeclareMajorIncident(user) ? `<button class="secondary-button" data-ed-incident="${incident ? 'stand-down' : 'declare'}">${h(t(incident ? 'Stand down major incident' : 'Declare major incident'))}</button>` : '';
  const actions = declare + (canWorkInEmergency(user) ? `${temporary}<button class="secondary-button" data-ed-arrival="expected">${h(t('Expected arrival'))}</button>${addButton('Register arrival', 'data-ed-arrival="arrived"')}` : '');
  const filters = boardFilters(), shown = filterBoard(entries, { ...filters, query: app.state.edQuery || '' }, user?.id, app.state.settings);
  const filterRow = `<div class="row wrap ed-filters">${field('Area', select('ed-filter-area', 'Area', [['', h(t('All areas'))], ['waiting', h(t('Waiting room'))], ...emergencyAreas.map(area => [area.id, h(t(area.label))])], filters.area || ''))}${field('Status', select('ed-filter-status', 'Status', [['', h(t('All statuses'))], ...edStatuses.map(item => [item, h(t(item))]), ['overdue', h(t('Over target'))]], filters.status || ''))}${field('Patients', select('ed-filter-scope', 'Patients', [['', h(t('All patients'))], ['mine', h(t('My patients'))], ['unassigned', h(t('No doctor assigned'))]], filters.scope || ''))}${shown.length < entries.length ? `<span class="small muted">${h(t('{shown} of {total} patients shown', { shown: shown.length, total: entries.length }))}</span>` : ''}${!shown.length && app.state.edQuery?.trim() ? `<button class="secondary-button" data-action="open-patient" data-query="${h(app.state.edQuery.trim())}">${app.icon('search')}${h(t('Search all patients'))}</button>` : ''}</div>`;
  const scan = `<form id="ed-scan-form" class="row ed-scan" role="search">${scanField('ed-scan', 'Scan wristband', { placeholder: 'Scan wristband or type its code', attributes: 'maxlength="40"', hideLabel: true })}<button class="secondary-button" type="submit">${h(t('Find patient'))}</button></form>`;
  const bays = emergencyAreas.flatMap(areaBays);
  const present = entries.filter(entry => entry.visit.status !== 'Expected');
  const occupied = new Set(entries.map(locationOf).filter(bay => bays.includes(bay)));
  return `${wardHeading('ed', { patients: present.length + waitingForBed.length, occupied: occupied.size, total: bays.length }, actions)}
    <div class="stack ed-workspace"><section class="panel"><div class="panel-header ed-toolbar"><label class="field ed-query"><span class="sr-only">${h(t('Search emergency patients'))}</span><input id="ed-search" type="search" placeholder="${h(t('Bay, name, code or presenting complaint'))}" value="${h(app.state.edQuery || '')}" autocomplete="off"/></label><div class="segmented"><button data-ed-mode="list" aria-pressed="${mode === 'list'}">${h(t('Waiting list'))}</button><button data-ed-mode="rooms" aria-pressed="${mode === 'rooms'}">${h(t('Room view'))}</button></div><details class="ed-scan-menu"><summary>${h(t('Scan wristband'))}</summary>${scan}</details></div>
    <div class="ed-status-counts" role="group" aria-label="${h(t('Status'))}"><button class="text-button" data-ed-status="" aria-pressed="${!filters.status}">${h(t('All patients'))} <strong>${entries.length}</strong></button>${metrics.map(([label, value, status]) => `<button class="text-button ${status === 'overdue' ? 'ed-overdue-count' : ''}" data-ed-status="${h(status)}" aria-pressed="${filters.status === status}">${h(t(label))} <strong>${value}</strong></button>`).join('')}</div>
    <div class="panel-body ed-patients">${filterRow}${mode === 'list' ? waitingList(shown) : roomView(entries, shown, filters.area || '')}</div></section>
    ${boardersPanel(waitingForBed)}${callDisplay(entries)}</div>`;
}

const visitPath = entry => `emergency/${encodeURIComponent(entry.record.patient.id)}/${encodeURIComponent(entry.encounter.id)}`;
const identity = entry => app.patientIdentity(entry.record.patient);
function showTemporaryBed() {
  const areas = [['', h(t('Choose a treatment area.'))], ...emergencyAreas.map(area => [area.id, h(t(area.label))])];
  app.openDialog('Temporary bed', `<form id="ed-bed-form" class="stack">
    ${field('Area', select('ed-bed-area', 'Area', areas, boardFilters().area || '', 'required'))}
    ${field('Bed name', `<input id="ed-bed-name" maxlength="8" autocomplete="off" placeholder="${h(t('Automatic numbering'))}"/>`)}
    ${errorBox()}</form>`, footer('ed-bed-form', 'Add bed'), 'Emergency department');
}
function showRemoveBed(id) {
  const bed = boardBeds().find(item => item.id === id);
  if (!bed) return;
  app.openDialog('Remove bed', `<form id="ed-remove-bed-form" data-id="${h(id)}" class="stack">
    <p>${h(t('Remove {name} from {area}?', { name: bed.name, area: recordText(bayArea(id).label) }))}</p>
    ${errorBox()}</form>`, footer('ed-remove-bed-form', 'Remove bed'), 'Emergency department');
}
// The chosen patient's age and sex, shown in place of the unknown patient's fields (unknown for a chart this user cannot read yet).
const patientSummary = id => { const patient = app.records().find(record => record.patient.id === id)?.patient; return patient?.age != null ? h(t('{age} years · {sex}', { age: patient.age, sex: recordText(patient.sex) })) : ''; };
const arrivalPatients = () => app.records().filter(record => !hasRecordedDeath(record) && !record.encounters.some(item => item.status === 'Active' && ['Emergency', 'Inpatient'].includes(item.type)));
function showArrival(expected) {
  const available = arrivalPatients();
  app.openDialog(expected ? 'Expected arrival' : 'Register arrival', `<form id="ed-arrival-form" class="stack" data-expected="${expected}">
    ${patientPicker('ed-patient', 'Patient', available, 'unknown', { extraOptions: [['unknown', 'Unknown patient']] })}
    <div class="row wrap spread"><span class="small muted" id="ed-patient-summary" aria-live="polite"></span>${canRegister(app.state.currentUser) ? `<button type="button" class="text-button" data-ed-register>${app.icon('plus')}${h(t('Register new patient'))}</button>` : ''}</div>
    <div class="field-grid" id="ed-unknown-fields">${field('Sex', select('ed-sex', 'Sex', [['', h(t('Choose'))], ['Male', r('Male')], ['Female', r('Female')]], '', 'required'))}${field('Estimated age', `<input id="ed-age" type="number" min="0" max="120" step="1" aria-label="${h(t('Estimated age'))}" required/>`)}</div>
    <div class="field-grid">${field('Arrival mode', select('ed-mode', 'Arrival mode', arrivalModes.map(item => [item, h(caseType(item))]), expected ? 'Ambulance' : 'Self-presented'))}${field('Case type', select('ed-level', 'Case type', careLevels.map(item => [item, h(caseType(item))]), 'General'))}</div>
    <p class="small muted">${h(t('Preselected: General ward care. Change it when the patient needs intensive or ambulatory care.'))}</p>
    ${letterFields(expected)}
    ${field('Presenting complaint', `<input id="ed-complaint" maxlength="200" aria-label="${h(t('Presenting complaint'))}" autocomplete="off" required/>`)}
    <fieldset><legend>${h(t('Characteristics'))}</legend><div class="choice-list">${flagsFor(app.state.settings).map(item => `<label><input type="checkbox" name="ed-flag" value="${h(item)}"/><span>${h(caseType(item))}</span></label>`).join('')}</div></fieldset>
    ${traumaTeam().length ? `<label class="check-row"><input type="checkbox" id="ed-trauma"/> ${h(t('Call trauma team'))}</label>` : ''}
    ${app.timeField('ed-time', expected ? 'Expected arrival time' : 'Arrival time', getDemoNow())}${errorBox()}</form>`, footer('ed-arrival-form', expected ? 'Register expected arrival' : 'Register arrival'), 'Emergency department');
}
// SIM17: the trauma team (organisation settings) gets one urgent message about the patient, which also opens the chart to them.
const traumaTeam = () => (app.state.settings?.traumaTeamIds || []).filter(id => id !== app.state.currentUser?.id);
const callTraumaTeam = (patientId, complaint) => app.saveChange('teamwork/messages', { patientId, recipientIds: traumaTeam(), text: `${t('Trauma team call')}: ${complaint}`, urgent: true }, 'Trauma team called.', { errorId: 'dialog-error' });
function showMajorIncident(action) {
  const declare = action === 'declare', incident = app.state.majorIncident;
  app.openDialog(declare ? 'Declare major incident' : 'Stand down major incident', `<form id="ed-incident-form" class="stack" data-incident="${h(action)}">${declare ? `<p class="small muted">${h(t('All signed-in staff see a red banner until the incident is stood down.'))}</p>` : `<p>${h(t('Declared {time} by {name}', { time: app.stamp(incident.declaredAt), name: incident.declaredBy }))}: ${h(incident.note)}</p>`}
    ${field('Note', `<textarea id="ed-incident-note" maxlength="300" rows="3" ${declare ? 'required' : ''}></textarea>`)}${errorBox()}</form>`, footer('ed-incident-form', declare ? 'Declare major incident' : 'Stand down major incident'), 'Emergency department');
}
function showVisit(key) {
  const entry = findEntry(key);
  if (!entry) return;
  const { record, encounter, visit } = entry, wait = waitState(visit, app.state.settings), level = triageLevel(visit.triage), expected = visit.status === 'Expected';
  const gcs = record.scores?.find(item => item.id === visit.triage?.gcsId && item.status === 'Recorded');
  const gcsDefinition = gcs && recordedScore(app.state.patientCase?.scores || {}, gcs);
  const gcsComponents = gcsDefinition?.items.map(item => [item.label, item.options?.[gcs.values[item.id]]?.[0]])
    .filter(([, points]) => points != null).map(([label, points]) => `${t(label)} ${points}`).join(' · ');
  const occupied = bay => boardEntries().some(other => (other.visit.ref || keyOf(other) !== key) && locationOf(other) === bay);
  // Occupied bays stay listed (the searchable list hides disabled options) so the picker shows occupancy; the server refuses them.
  const places = [['', r('Waiting room')], ...emergencyAreas.flatMap(area => areaBays(area).map(bay => [bay, r(bayLabel(bay)) + ' · ' + h(t(bay === locationOf(entry) ? 'Current bay' : occupied(bay) ? 'Occupied' : 'Free'))]))];
  const rows = [
    ['Status', h(t(visit.status))],
    ['Arrival', `${visit.arrivalMode ? h(t(visit.arrivalMode)) + ' · ' : ''}${visit.arrivedAt ? h(app.stamp(visit.arrivedAt)) : h(t('Expected {time}', { time: app.stamp(visit.expectedAt || encounter.start) }))}`],
    ['Waiting time', `${h(waitText(wait.minutes))}${wait.target !== null ? ' · ' + h(t('target {minutes} min', { minutes: wait.target })) : ''}${wait.overdue ? ` <span class="badge amber">${h(t('Over target'))}</span>` : ''}`],
    ['Triage', level ? `${triageBadge(visit)} ${h(t(triageSystems.find(system => system.id === visit.triage.system).label))} · ${h(visit.triage.complaint)}${visit.triage.discriminator ? ' · ' + h(visit.triage.discriminator) : ''}${visit.triage.score ? ` · ${h(t(visit.triage.score.name))} ${visit.triage.score.score}` : visit.triage.news2 != null ? ' · NEWS2 ' + visit.triage.news2 : ''}` : h(t('Not triaged'))],
    ...(gcs ? [['Glasgow Coma Scale', h([gcs.correction?.total ?? gcs.display, gcsComponents].filter(value => value != null && value !== '').join(' · '))]] : []),
    ['Wristband code', `<code>${h(wristbandCode(record.patient))}</code>`],
    ...(visit.transferLetter ? [[visit.arrivalMode === 'Ambulance' ? 'Ambulance handover' : 'Transfer letter', transferLetterFields.filter(([key]) => visit.transferLetter[key]).map(([key, label]) => `${h(t(letterLabel(key, label, visit.arrivalMode === 'Ambulance')))}: ${h(visit.transferLetter[key]).replace(/\r?\n/g, '<br>')}`).join('<br>')]] : []),
  ];
  const form = canWorkInEmergency(app.state.currentUser) ? `<form id="ed-update-form" class="stack" data-key="${h(key)}" data-version="${visit.version}">
    <div class="field-grid">${field('Status', select('ed-status', 'Status', edStatuses.filter(item => item !== 'Expected' || expected).map(item => [item, h(caseType(item))]), visit.status, expected ? 'disabled' : ''))}${staffPicker('ed-doctor', 'Doctor', doctors(), visit.doctorId)}${staffPicker('ed-nurse', 'Nurse', nurses(), visit.nurseId)}</div>
    <div class="field-grid">${field('Location', searchableSelect('ed-bay', 'Location', places, locationOf(entry) || ''))}${field('Case type', select('ed-level', 'Case type', careLevels.map(item => [item, h(caseType(item))]), visit.careLevel))}${field('Arrival mode', select('ed-mode', 'Arrival mode', arrivalModes.map(item => [item, h(caseType(item))]), visit.arrivalMode || 'Self-presented'))}</div>
    <fieldset><legend>${h(t('Characteristics'))}</legend><div class="choice-list">${flagsFor(app.state.settings).map(item => `<label><input type="checkbox" name="ed-flag" value="${h(item)}" ${visit.flags.includes(item) ? 'checked' : ''}/><span>${h(caseType(item))}</span></label>`).join('')}</div></fieldset>
    ${visit.transferLetter ? '' : letterFields(visit.arrivalMode === 'Ambulance', false)}${errorBox()}</form>` : '';
  const button = (action, label) => `<button class="secondary-button" data-ed-action="${action}" data-ed-key="${h(key)}">${h(t(label))}</button>`;
  const extra = canWorkInEmergency(app.state.currentUser) ? [expected ? button('arrive', 'Record arrival') : button('triage', visit.triage ? 'Re-triage' : 'Triage'), expected ? '' : button('call', 'Call in'), expected ? '' : `<button class="secondary-button" data-spc-resus="${h(record.patient.id)}">${h(t('Resuscitation / trauma protocol'))}</button>`, traumaTeam().length ? `<button class="secondary-button" data-ed-trauma="${h(key)}">${h(t('Call trauma team'))}</button>` : '', button('depart', 'ED departure or admission')].join('') : '';
  app.openDialog('Emergency visit', `${identity(entry)}<dl class="source-details">${rows.map(([label, value]) => `<dt>${h(t(label))}</dt><dd>${value}</dd>`).join('')}</dl>${form}`, `<button class="secondary-button" data-patient-chart="${h(record.patient.id)}">${h(t('Open chart'))}</button>${extra}${form ? `<button type="submit" form="ed-update-form" class="primary-button">${h(t('Save changes'))}</button>` : ''}`, 'Emergency department');
}
// SIM13 0E7: the colour is named too, so the category reads the same without colour vision.
const colourNames = { red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', blue: 'Blue' };
const levelChoices = (systemId, selected) => triageSystems.find(system => system.id === systemId).levels.map(item => `<label class="ed-level triage-${item.colour}"><input type="radio" name="ed-level" value="${item.level}" ${item.level === selected ? 'checked' : ''} required/><span><strong>${r(item.label)}</strong> <span class="muted small">${h(t(colourNames[item.colour]))} · ${h(t('Doctor within {minutes} min', { minutes: item.minutes }))}</span></span></label>`).join('');

function triageGcsFields() {
  const score = enabledScores(app.state.patientCase?.scores).find(item => item.id === 'gcs');
  if (!score || score.items.length !== 3 || !['eye', 'verbal', 'motor'].every(id => score.items.some(item => item.id === id && item.options?.length))) return '';
  // Placed beside Consciousness in the observation grid, where the triage nurse looks for it.
  return `<input type="hidden" data-ed-gcs-revision="${score.revision || 0}"/>${score.items.map(({ id, label, options }) => field(label, select(`ed-gcs-${id}`, label, [['', h(t('Not recorded'))], ...options.map(([points, response], index) => [index, `${points} · ${r(response)}`])], ''))).join('')}`;
}
function showTriage(key) {
  const entry = findEntry(key);
  if (!entry) return;
  const triage = entry.visit.triage, system = triage?.system || (entry.record.patient.age < 16 ? 'paediatric' : 'mts');
  const vital = (id, label, attributes) => field(label, `<input id="ed-v-${id}" ${['temperature', 'capillaryGlucose', 'weight', 'oxygenFlow'].includes(id) ? decimalInput : 'type="number"'} ${attributes} aria-label="${h(t(label))}"/>`);
  // SIM17: a child's triage records the bedside PEWS observations; the weight and oxygen flow serve every age.
  const child = !newsApplies(entry.record.patient);
  const paediatric = child ? `${field('Respiratory effort', select('ed-v-respiratoryEffort', 'Respiratory effort', [['', h(t('Not recorded'))], ...respiratoryEfforts.map(([code, label]) => [code, h(t(label))])], ''))}${vital('capillaryRefill', 'Capillary refill (s)', 'min="0" max="60"')}` : '';
  app.openDialog('Triage', `<form id="ed-triage-form" class="stack" data-key="${h(key)}" data-version="${entry.visit.version}">${identity(entry)}
    ${field('Triage system', select('ed-system', 'Triage system', triageSystems.map(item => [item.id, h(t(item.label))]), system))}
    <fieldset><legend>${h(t('Triage category'))}</legend><div class="choice-list" id="ed-levels">${levelChoices(system, triage?.level)}</div></fieldset>
    ${field('Presenting complaint', `<input id="ed-complaint" maxlength="200" aria-label="${h(t('Presenting complaint'))}" value="${h(triage?.complaint || entry.encounter.reason)}" required/>`)}
    <div id="ed-mts-field" ${system === 'mts' ? '' : 'hidden'}>${field('Presentation and discriminator', `<span class="select-wrap"><select id="ed-mts" aria-label="${h(t('Presentation and discriminator'))}"><option value="">${h(t('Choose'))}</option>${mtsDemoPresentations.map((item, index) => `<optgroup label="${h(t(item.label))}">${item.discriminators.map(([label, level], position) => `<option value="${index}|${position}">${h(t(item.label))} · ${h(t(label))} →${r(triageSystems[0].levels[level - 1].label)}</option>`).join('')}</optgroup>`).join('')}</select></span>`)}<p class="small muted" id="ed-mts-note">${h(t('Demo presentations, not the licensed MTS flowcharts. The proposed category can be changed.'))}</p></div>
    ${field('Discriminator', `<input id="ed-discriminator" maxlength="200" aria-label="${h(t('Discriminator'))}" value="${h(triage?.discriminator || '')}"/>`)}
    <fieldset><legend>${h(t('Triage observations (optional)'))}</legend><div class="field-grid">${vital('heartRate', 'Heart rate', 'min="20" max="250"')}${vital('systolic', 'Systolic blood pressure', 'min="40" max="300"')}${vital('diastolic', 'Diastolic blood pressure', 'min="20" max="160"')}${vital('respiratoryRate', 'Respiratory rate', 'min="4" max="60"')}${vital('spo2', 'Oxygen saturation', 'min="50" max="100"')}${vital('temperature', 'Temperature', 'min="30" max="43"')}${vital('pain', 'Pain (NRS 0–10)', 'min="0" max="10"')}${vital('capillaryGlucose', 'Capillary glucose (mmol/L)', 'min="0.5" max="40"')}${field('Consciousness', select('ed-v-consciousness', 'Consciousness', [['', h(t('Not recorded'))], ...consciousnessLevels.map(([code, label]) => [code, `${code} · ${r(label)}`])], ''))}${triageGcsFields()}${paediatric}${vital('weight', 'Weight (kg)', 'min="0.5" max="400"')}${field('Oxygen device', select('ed-v-oxygenDevice', 'Oxygen device', [['', h(t('Not recorded'))], ...oxygenDevices.filter(([code]) => code !== 'none').map(([code, label]) => [code, h(t(label))])], ''))}${vital('oxygenFlow', 'Oxygen flow (L/min)', 'min="0.5" max="60"')}</div>
    <label class="check-row"><input type="checkbox" id="ed-v-oxygen"/> ${h(t('On supplemental oxygen'))}</label><p class="small muted">${h(t(child ? 'Saved as an observation set; bedside PEWS is calculated when the set is complete (blood pressure and capillary refill included).' : 'Saved as an observation set; NEWS2 is calculated when the set is complete.'))}</p></fieldset>
    ${wristbandField(entry.record.patient.id)}${errorBox()}</form>`, footer('ed-triage-form', 'Save triage'), 'Emergency department');
}
function wardOptions() {
  return bedDepartments().filter(department => !department.emergency).map(department => `<optgroup label="${h(recordText(department.label))}">${department.wards.map(ward => `<option value="${h(ward.label)}">${r(ward.label)}</option>`).join('')}</optgroup>`).join('');
}
function showDeparture(key) {
  const entry = findEntry(key);
  if (!entry) return;
  const user = app.state.currentUser, warnings = dischargeWarnings(entry.record);
  const firstWard = bedDepartments().find(department => !department.emergency).wards[0].label;
  const review = warnings.length ? `<div class="reversal-preview" id="ed-review"><div class="eyebrow">${h(t('Review before discharge'))}</div><ul>${warnings.map(item => `<li>${h(t(item.kind === 'infusion' ? 'Running infusion: {medicine}' : 'Active prescription: {medicine}', { medicine: recordText(item.name) }))}</li>`).join('')}</ul><label class="check-row"><input type="checkbox" id="ed-confirm"/> ${h(t('I have reviewed these and want to discharge the patient.'))}</label></div>` : '';
  // SIM16 1a0: nothing is preselected, so "left without being seen" is never recorded by default; nurses see who decides the rest.
  app.openDialog('ED departure or admission', `<form id="ed-depart-form" class="stack" data-key="${h(key)}" data-version="${entry.visit.version}">${identity(entry)}<div id="ed-wristband-field">${wristbandField(entry.record.patient.id)}</div>
    ${field('Disposition', select('ed-disposition', 'Disposition', [['', h(t('Choose'))], ...dispositions.map(item => [item, h(caseType(item)), !canDepart(user, item)])], '', 'required'))}${canAdmit(user) ? '' : `<p class="small muted">${h(t('Only doctors and residents decide the disposition; nurses record patients who left without being seen.'))}</p>`}
    <div id="ed-admission" class="stack" hidden>${isolationWarning(entry.record.patient.id) ? `<p class="feedback error" role="alert">${h(isolationWarning(entry.record.patient.id))}</p>` : ''}<div class="field-grid">${field('Ward', `<span class="select-wrap"><select data-searchable id="ed-ward" aria-label="${h(t('Ward'))}">${wardOptions()}</select></span>`)}${bedField('ed-bed', firstWard, entry.record)}</div>${serviceField(firstWard)}
    ${field('Reason for admission', `<input id="ed-reason" maxlength="200" aria-label="${h(t('Reason for admission'))}" value="${h(entry.visit.triage?.complaint || entry.encounter.reason)}"/>`)}${staffPicker('ed-responsible', 'Responsible clinician', doctors(), wardDoctor(user, firstWard))}
    ${staffPicker('ed-receiving-nurse', 'Receiving nurse', wardNurses(firstWard), '')}${field('Handover note', '<textarea id="ed-handover" maxlength="2000" rows="3"></textarea>')}<p class="small muted">${h(t('The responsible clinician and receiving nurse join the patient’s care team, so the ward sees the patient.'))}</p><p class="small muted">${h(t('Going to theatre first? Admit the patient to the ward or ICU bed they go to after the operation.'))}</p></div>
    <div id="ed-transfer" class="stack" hidden>${field('Receiving hospital', '<input id="ed-hospital" maxlength="200"/>')}${field('Reason for transfer', '<textarea id="ed-transfer-reason" maxlength="2000" rows="3"></textarea>')}</div>
    <div id="ed-home" class="stack" hidden>${field('Home instructions leaflet', searchableSelect('ed-leaflet', 'Home instructions leaflet', [['', h(t('None'))], ...(app.state.orderConfig?.forms || []).filter(item => item.kind === 'Leaflet').map(item => [item.id, r(item.label)])], ''))}<p class="small muted">${h(t('The leaflet opens after the departure is recorded, to adapt and issue.'))}</p></div>
    ${app.timeField('ed-time', 'Departure time', getDemoNow())}${review}${errorBox()}</form>`, footer('ed-depart-form', 'Record departure'), 'Emergency department');
  toggleDeparture();
  app.dialog.querySelector('#ed-depart-form').dataset.defaultTime = app.dialog.querySelector('#ed-time').value;
}
function showCancelTransfer(key) {
  const [patientId, encounterId] = key.split('|'), record = app.records().find(item => item.patient.id === patientId);
  const visit = record?.emergency?.find(item => item.encounterId === encounterId);
  if (!visit?.transfer) return;
  app.openDialog('Cancel ward transfer', `<form id="ed-cancel-transfer-form" class="stack" data-key="${h(key)}" data-version="${visit.version}">${identity({ record })}<p>${h(t('Return the patient to the emergency department to correct the destination ward.'))}</p>${field('Reason', '<input id="ed-cancel-reason" maxlength="200" required/>')}${errorBox()}</form>`, footer('ed-cancel-transfer-form', 'Cancel ward transfer'), 'Emergency department');
}
// Admission fields only for "Admitted to ward"; no wristband check for a patient who has already left.
function toggleDeparture() {
  const disposition = app.dialog.querySelector('#ed-disposition').value;
  app.dialog.querySelector('#ed-admission').hidden = disposition !== 'Admitted to ward';
  app.dialog.querySelector('#ed-transfer').hidden = disposition !== 'Other hospital';
  app.dialog.querySelector('#ed-home').hidden = disposition !== 'Home';
  for (const id of ['ed-hospital', 'ed-transfer-reason']) app.dialog.querySelector('#' + id).required = disposition === 'Other hospital';
  app.dialog.querySelector('#ed-wristband-field').hidden = disposition === 'Left without being seen';
  const review = app.dialog.querySelector('#ed-review');
  if (review) review.hidden = disposition === 'Admitted to ward';
  app.dialog.querySelector('#ed-wristband')?.toggleAttribute('required', disposition !== 'Left without being seen');
  // SIM13 0D21: for an admission the same time is when the inpatient stay starts.
  const timeLabel = t(disposition === 'Admitted to ward' ? 'Admission time' : 'Departure time');
  app.dialog.querySelector('#ed-time-field').firstChild.textContent = timeLabel;
  app.dialog.querySelector('#ed-time').setAttribute('aria-label', timeLabel);
  app.dialog.querySelector('#ed-time').closest('.date-time-control')?.updateDateTimePicker?.();
  app.dialog.querySelector('button[form="ed-depart-form"]').textContent = t(disposition === 'Admitted to ward' ? 'Record admission' : 'Record departure');
}

function readTime() {
  try { return app.readInputTime('#ed-time') || null; } catch (error) { showError(error.message); return undefined; }
}
function save(form) {
  const value = id => app.dialog.querySelector('#' + id)?.value.trim();
  if (form.id === 'ed-bed-form') {
    const area = value('ed-bed-area');
    return app.saveChange('emergency/beds', { area, name: value('ed-bed-name') }, 'Bed added.', { errorId: 'dialog-error', afterSave() {
      const filters = boardFilters();
      app.state.edMode = 'rooms';
      localStorage.setItem(filterKey(), JSON.stringify({ ...filters, mode: 'rooms', area: filters.area ? area : '' }));
      requestAnimationFrame(() => app.root.querySelector(`[data-ed-drop="${area}"] .ed-bay:last-child`)?.scrollIntoView({ block: 'nearest' }));
    } });
  }
  if (form.id === 'ed-incident-form') return app.saveChange('emergency/major-incident', { action: form.dataset.incident, note: value('ed-incident-note') || null }, form.dataset.incident === 'declare' ? 'Major incident declared.' : 'Major incident stood down.', { errorId: 'dialog-error' });
  if (form.id === 'ed-remove-bed-form') return app.saveChange('emergency/beds/remove', { id: form.dataset.id }, 'Bed removed.', { errorId: 'dialog-error' });
  const flags = () => [...app.dialog.querySelectorAll('input[name="ed-flag"]:checked')].map(input => input.value);
  if (form.id === 'ed-cancel-transfer-form') {
    const [patientId, encounterId] = form.dataset.key.split('|');
    return app.saveChange(`emergency/${encodeURIComponent(patientId)}/${encodeURIComponent(encounterId)}/cancel-transfer`, { expectedVersion: Number(form.dataset.version), reason: value('ed-cancel-reason') }, 'Ward transfer cancelled.', { errorId: 'dialog-error' });
  }
  const handover = () => {
    const transferLetter = Object.fromEntries(transferLetterFields.map(([key]) => [key, value(`ed-letter-${key}`) || null]));
    return Object.values(transferLetter).some(Boolean) ? { transferLetter } : {};
  };
  if (form.id === 'ed-arrival-form') {
    const time = readTime();
    if (time === undefined) return;
    const patient = value('ed-patient'), sex = value('ed-sex'), age = Number(value('ed-age'));
    const body = { ...(patient === 'unknown' ? { unknown: { sex, age, name: unknownName(sex, age) } } : { patientId: patient }), expected: form.dataset.expected === 'true', time, arrivalMode: value('ed-mode'), careLevel: value('ed-level'), complaint: value('ed-complaint'), flags: flags(), ...handover() };
    // Another arrival can appear in the same workspace refresh. Only use this request's identity.
    const trauma = app.dialog.querySelector('#ed-trauma')?.checked;
    return app.saveChange('emergency/arrivals', body, body.expected ? 'Expected arrival registered.' : 'Arrival registered.', { errorId: 'dialog-error', afterSave({ registeredPatientId }) {
      const arrivedId = body.patientId || registeredPatientId;
      if (trauma && arrivedId) callTraumaTeam(arrivedId, body.complaint);
    } });
  }
  const entry = findEntry(form.dataset.key);
  if (!entry) return;
  // Compare with the visit the user reviewed, even if a background refresh has arrived.
  const base = { expectedVersion: Number(form.dataset.version) };
  if (form.id === 'ed-update-form') {
    return app.saveChange(`${visitPath(entry)}/update`, { ...base, ...(entry.visit.status === 'Expected' ? {} : { status: value('ed-status') }), doctorId: value('ed-doctor') || null, nurseId: value('ed-nurse') || null, bay: value('ed-bay') || null, careLevel: value('ed-level'), arrivalMode: value('ed-mode'), flags: flags(), ...handover() }, 'Emergency visit updated.', { errorId: 'dialog-error' });
  }
  if (form.id === 'ed-triage-form') {
    const values = {};
    for (const id of ['heartRate', 'systolic', 'diastolic', 'respiratoryRate', 'spo2', 'temperature', 'pain', 'capillaryGlucose', 'weight', 'capillaryRefill', 'oxygenFlow']) if (value('ed-v-' + id)) values[id] = decimal(value('ed-v-' + id));
    for (const id of ['consciousness', 'respiratoryEffort', 'oxygenDevice']) if (value('ed-v-' + id)) values[id] = value('ed-v-' + id);
    // A chosen oxygen device means supplemental oxygen.
    if (Object.keys(values).length) values.oxygen = Boolean(values.oxygenDevice) || app.dialog.querySelector('#ed-v-oxygen').checked;
    const level = Number(app.dialog.querySelector('input[name="ed-level"]:checked')?.value);
    const gcsFields = form.querySelector('[data-ed-gcs-revision]');
    const gcsInputs = [...form.querySelectorAll('select[id^="ed-gcs-"]')];
    const gcsValues = Object.fromEntries(gcsInputs.filter(input => input.value !== '').map(input => [input.id.slice('ed-gcs-'.length), Number(input.value)]));
    const gcs = Object.keys(gcsValues).length ? { values: gcsValues, revision: Number(gcsFields.dataset.edGcsRevision) } : null;
    return app.saveChange(`${visitPath(entry)}/triage`, { ...base, system: value('ed-system'), level, complaint: value('ed-complaint'), discriminator: value('ed-discriminator') || null, ...(Object.keys(values).length ? { values } : {}), ...(gcs ? { gcs } : {}), ...(wristbandRequired() ? { wristband: value('ed-wristband') } : {}) }, 'Triage saved.', { errorId: 'dialog-error' });
  }
  if (form.id === 'ed-depart-form') {
    const time = value('ed-time') === form.dataset.defaultTime ? null : readTime();
    if (time === undefined) return;
    const disposition = value('ed-disposition'), admitted = disposition === 'Admitted to ward', leaflet = disposition === 'Home' && value('ed-leaflet');
    if (disposition === 'Other hospital' && (!value('ed-hospital') || !value('ed-transfer-reason'))) return showError('Enter the receiving hospital and reason for transfer.');
    return app.saveChange(`${visitPath(entry)}/depart`, { ...base, time, disposition, ...(disposition === 'Other hospital' ? { receivingHospital: value('ed-hospital'), transferReason: value('ed-transfer-reason') } : {}), ...(admitted ? { departmentId: value('treating-unit'), ward: value('ed-ward'), bed: value('ed-bed') || null, reason: value('ed-reason'), responsibleUserId: value('ed-responsible'), ...(value('ed-receiving-nurse') ? { receivingNurseId: value('ed-receiving-nurse') } : {}), ...(value('ed-handover') ? { handoverNote: value('ed-handover') } : {}) } : { confirmWarnings: Boolean(app.dialog.querySelector('#ed-confirm')?.checked) }), ...(wristbandRequired() && disposition !== 'Left without being seen' ? { wristband: value('ed-wristband') } : {}) }, admitted ? 'Admission recorded.' : 'Departure recorded.', { errorId: 'dialog-error', afterSave: () => { if (leaflet) { app.state.patientId = entry.record.patient.id; showLeaflet(leaflet); } } });
  }
}
function scan(code) {
  const wanted = code.trim().toUpperCase();
  const found = app.records().find(record => record.patient.id.toUpperCase() === wanted || record.patient.personalCode.toUpperCase() === wanted);
  if (!found) { app.feedback('No patient has this wristband code.', true); app.render(); return; }
  app.openChart(found.patient.id);
}

export function installEmergency(context) {
  app = context;
  const click = event => {
    const target = event.target.closest('[data-ed-incident], [data-ed-trauma], [data-ed-add-bed], [data-ed-remove-bed], [data-ed-arrival], [data-ed-register], [data-ed-visit], [data-ed-cancel-transfer], [data-ed-action], [data-ed-mode], [data-ed-sort], [data-ed-status], [data-patient-chart]');
    if (!target) return;
    const { dataset } = target;
    if (dataset.patientChart) { app.dialog.close(); app.openChart(dataset.patientChart); return; }
    if (dataset.edIncident) return showMajorIncident(dataset.edIncident);
    if (dataset.edTrauma) { const entry = findEntry(dataset.edTrauma); if (entry) callTraumaTeam(entry.record.patient.id, entry.visit.triage?.complaint || entry.encounter.reason); return; }
    if (target.hasAttribute('data-ed-add-bed')) return showTemporaryBed();
    if (dataset.edRemoveBed) return showRemoveBed(dataset.edRemoveBed);
    if (dataset.edArrival) { showArrival(dataset.edArrival === 'expected'); return; }
    // The registration dialog replaces this one and returns to the arrival form with the new patient chosen.
    if (dataset.edRegister !== undefined) { showRegister({ pickerId: 'ed-patient', eligible: arrivalPatients }); return; }
    if (dataset.edVisit) { showVisit(dataset.edVisit); return; }
    if (dataset.edCancelTransfer) { showCancelTransfer(dataset.edCancelTransfer); return; }
    if (dataset.edMode) { app.state.edMode = dataset.edMode; localStorage.setItem(filterKey(), JSON.stringify({ ...boardFilters(), mode: dataset.edMode })); app.render(); return; }
    if (target.hasAttribute('data-ed-status')) {
      const filters = boardFilters(), status = filters.status === dataset.edStatus ? '' : dataset.edStatus;
      localStorage.setItem(filterKey(), JSON.stringify({ ...filters, status }));
      app.render();
      [...app.root.querySelectorAll('[data-ed-status]')].find(button => button.dataset.edStatus === dataset.edStatus)?.focus();
      return;
    }
    if (dataset.edSort) {
      const current = app.state.edSort || { key: 'priority', direction: 1 };
      app.state.edSort = { key: dataset.edSort, direction: current.key === dataset.edSort ? -current.direction : 1 };
      app.render();
      app.root.querySelector(`[data-ed-sort="${dataset.edSort}"]`)?.focus();
      return;
    }
    const entry = findEntry(dataset.edKey);
    if (!entry) return;
    if (dataset.edAction === 'triage') showTriage(dataset.edKey);
    else if (['asq', 'observe'].includes(dataset.edAction)) {
      const open = dataset.edAction === 'asq' ? () => app.showScore('asq') : app.openObservation;
      app.openChart(entry.record.patient.id, null, false, entry.encounter.id, false, null, open);
    } else if (dataset.edAction === 'depart') showDeparture(dataset.edKey);
    else app.saveChange(`${visitPath(entry)}/${dataset.edAction}`, { expectedVersion: entry.visit.version }, dataset.edAction === 'arrive' ? 'Arrival recorded.' : 'Patient called in.', { errorId: 'dialog-error' });
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('submit', event => { if (event.target.id.startsWith('ed-')) { event.preventDefault(); save(event.target); } });
  app.root.addEventListener('change', event => {
    const key = { 'ed-filter-area': 'area', 'ed-filter-status': 'status', 'ed-filter-scope': 'scope' }[event.target.id];
    if (!key) return;
    localStorage.setItem(filterKey(), JSON.stringify({ ...boardFilters(), [key]: event.target.value }));
    app.render();
  });
  app.root.addEventListener('input', event => {
    if (event.target.id !== 'ed-search') return;
    const position = event.target.selectionStart;
    app.state.edQuery = event.target.value;
    app.render();
    const search = app.root.querySelector('#ed-search');
    search.focus({ preventScroll: true });
    search.setSelectionRange(position, position);
  });
  app.root.addEventListener('submit', event => { if (event.target.id === 'ed-scan-form') { event.preventDefault(); scan(app.root.querySelector('#ed-scan').value); } });
  app.dialog.addEventListener('change', event => {
    if (event.target.id === 'ed-mode' && app.dialog.querySelector('[data-letter-label="summary"]')) relabelLetter(event.target.value === 'Ambulance');
    if (event.target.id === 'ed-patient') app.dialog.querySelector('#ed-unknown-fields').hidden = event.target.value !== 'unknown';
    if (event.target.id === 'ed-patient') for (const id of ['#ed-age', '#ed-sex']) app.dialog.querySelector(id).required = event.target.value === 'unknown';
    if (event.target.id === 'ed-patient') app.dialog.querySelector('#ed-patient-summary').innerHTML = patientSummary(event.target.value);
    if (event.target.id === 'ed-system') { app.dialog.querySelector('#ed-levels').innerHTML = levelChoices(event.target.value); app.dialog.querySelector('#ed-mts-field').hidden = event.target.value !== 'mts'; }
    if (event.target.id === 'ed-mts' && event.target.value) {
      const [presentation, index] = event.target.value.split('|').map(Number), [label, level] = mtsDemoPresentations[presentation].discriminators[index];
      app.dialog.querySelector('#ed-discriminator').value = t(label);
      app.dialog.querySelector(`input[name="ed-level"][value="${level}"]`).checked = true;
      app.dialog.querySelector('#ed-mts-note').textContent = t('Proposed category: {category}. Confirm or change it.', { category: recordText(triageSystems[0].levels[level - 1].label) });
    }
    // The letter's reason starts the presenting complaint, so it is not typed twice (1E5).
    if (event.target.id === 'ed-letter-reason' && !app.dialog.querySelector('#ed-complaint').value.trim()) app.dialog.querySelector('#ed-complaint').value = event.target.value.trim().split('\n')[0].slice(0, 200);
    if (event.target.id === 'ed-disposition') toggleDeparture();
    if (event.target.id === 'ed-ward') {
      const form = event.target.form, user = app.state.currentUser, responsible = form.querySelector('#ed-responsible');
      refreshBedField(app.dialog.querySelector('#ed-bed'), event.target.value, findEntry(form.dataset.key)?.record);
      // Keep a doctor the user chose; otherwise follow the ward.
      if (['', user.id].includes(responsible.value)) setStaffPickerValues(form, 'ed-responsible', [wardDoctor(user, event.target.value)].filter(Boolean));
      form.querySelector('[data-staff-picker="ed-receiving-nurse"]').outerHTML = staffPicker('ed-receiving-nurse', 'Receiving nurse', wardNurses(event.target.value), form.querySelector('#ed-receiving-nurse').value);
    }
  });
  // Drag and drop moves a patient between the waiting room and bays; Manage visit offers the same move by keyboard.
  app.root.addEventListener('dragstart', event => {
    const source = event.target.closest?.('[data-ed-drag]');
    if (!source) return;
    event.dataTransfer.setData('text/plain', source.dataset.edDrag);
    event.dataTransfer.effectAllowed = 'move';
  });
  app.root.addEventListener('dragover', event => { const zone = event.target.closest?.('[data-ed-drop]'); if (zone && zone.dataset.edDrop !== 'expected') event.preventDefault(); });
  app.root.addEventListener('drop', event => {
    const zone = event.target.closest?.('[data-ed-drop]'), entry = findEntry(event.dataTransfer.getData('text/plain'));
    if (!zone || !entry || zone.dataset.edDrop === 'expected') return;
    event.preventDefault();
    const bay = emergencyAreas.some(area => area.id === zone.dataset.edDrop) ? undefined : zone.dataset.edDrop === 'waiting' ? null : zone.dataset.edDrop;
    if (bay === undefined || bay === locationOf(entry)) return;
    app.quickChange(`${visitPath(entry)}/update`, { expectedVersion: entry.visit.version, bay }, 'Patient moved.');
  });
}
