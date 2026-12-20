import { allows, fieldAccessLevel } from './permissions.js';
import { t, recordText } from './i18n.js';
import { canManageBeds } from './care-teams.js';
import { addButton, h, icon, r, selectOptions, pageHeading } from './views.js';

// Fictional sites; a profile setting only, the wards below are shared.
export const hospitals = [
  { id: 'central', label: 'Taara Regional Hospital', providerCode: 'DEMO-CENTRAL' },
  { id: 'lakeside', label: 'Uku General Hospital', providerCode: 'DEMO-LAKESIDE' },
];

// The departments that have wards, with their wards: derived from the organisation structure (the orgUnits catalogue an
// administrator edits) by wardStructure. This sample list matches the seeded structure and is replaced in place by
// useWardStructure whenever a workspace arrives, so every reader of `departments` sees the current wards.
export const departments = [
  { id: 'medicine', label: 'Internal medicine', wards: [{ id: '4b', label: 'Ward 4B' }, { id: '4a', label: 'Ward 4A' }] },
  { id: 'surgery', label: 'General surgery', wards: [{ id: '3a', label: 'Ward 3A' }] },
  // The emergency department is a unit staff can work in; its treatment bays are below, not ward beds.
  { id: 'emergency', label: 'Emergency medicine', emergency: true, wards: [{ id: 'ed', label: 'Emergency department' }] },
  // W10: ward labels reduce to their ids (ICU, Recovery) like 'Ward 4B' does, so patient locations find their beds.
  { id: 'intensive-care', label: 'Anaesthesia and intensive care', wards: [{ id: 'icu', label: 'ICU' }, { id: 'recovery', label: 'Recovery' }] },
  { id: 'palliative-care', label: 'Palliative and hospice care', wards: [{ id: 'hospice', label: 'Hospice' }] },
  { id: 'obstetrics', label: 'Obstetrics', wards: [{ id: 'delivery', label: 'Delivery unit' }, { id: 'postnatal', label: 'Postnatal ward' }] },
  { id: 'neonatology', label: 'Neonatology', wards: [{ id: 'nicu', label: 'NICU' }] },
  { id: 'nephrology', label: 'Nephrology', wards: [{ id: 'renal', label: 'Nephrology ward' }] },
  { id: 'radiology', label: 'Radiology', wards: [{ id: 'radiology-unit', label: 'Radiology unit' }] },
  { id: 'paediatrics', label: 'Paediatric department', wards: [{ id: 'paed', label: 'Paediatric ward' }] },
  { id: 'psychiatry', label: 'Psychiatric department', wards: [{ id: 'psych', label: 'Psychiatric ward' }] },
];
// Units other modules name directly, so the structure always keeps them with their type and name: the emergency module's
// department and unit (bays, triage), and the wards that theatre recovery and intensive care move patients to by name.
export const fixedUnits = [{ id: 'emergency', type: 'Department' }, { id: 'ed', type: 'Ward', label: 'Emergency department' }, { id: 'icu', type: 'Ward', label: 'ICU' }, { id: 'recovery', type: 'Ward', label: 'Recovery' }];
// Departments in catalogue order, each with the Ward units directly under it; a department without wards is left out.
export function wardStructure(units) {
  return units.filter(unit => unit.type === 'Department').map(unit => ({
    id: unit.id, label: unit.label, ...(unit.id === 'emergency' ? { emergency: true } : {}),
    wards: units.filter(item => item.type === 'Ward' && item.parent === unit.id).map(ward => ({ id: ward.id, label: ward.label })),
  })).filter(department => department.wards.length);
}
// Clinical assignments come from the organisation, never from bed counts or temporary allocations.
const departmentStaff = new Map(), additionalHomes = new Map();
const ids = value => (value || '').split(';').map(id => id.trim()).filter(Boolean);
export function useWardStructure(units) {
  const next = units?.length ? wardStructure(units) : null;
  if (!next?.length) return;
  departments.splice(0, departments.length, ...next);
  departmentStaff.clear();
  additionalHomes.clear();
  for (const unit of units) {
    if (unit.type === 'Ward') additionalHomes.set(unit.id, ids(unit.extraHomes));
    if (!['Department', 'Ward'].includes(unit.type)) continue;
    for (const id of ids(unit.staff)) {
      if (!departmentStaff.has(id)) departmentStaff.set(id, new Set());
      departmentStaff.get(id).add(unit.type === 'Ward' ? unit.parent : unit.id);
    }
  }
}
export const wardById = id => departments.flatMap(department => department.wards).find(ward => ward.id === id);
// A patient location names its ward by label ("Ward 4B"); older locations may give only the ward's short name ("4B").
const wardKey = value => String(value || '').replace(/^ward\s*/i, '').toLowerCase();
export const locatedIn = (location, ward) => Boolean(location) && [wardKey(ward.label), ward.id.toLowerCase()].includes(wardKey(location));
// A transfer updates the encounter's location. Its first move still records the original ward.
export function wardTimeline(record, stay, locationChanges = []) {
  const start = Date.parse(stay.start), end = stay.status === 'Active' ? Infinity : Date.parse(stay.end);
  const moves = (record.events || []).filter(event => event.encounterId === stay.id && event.wardTo);
  for (const change of locationChanges) {
    if (change.patientId !== record.patient.id || change.entityType !== 'location') continue;
    moves.push({ time: change.at || change.time, wardFrom: change.before?.ward, wardTo: change.after?.setting === 'Inpatient' ? change.after.ward : null });
  }
  const own = moves.filter(move => Date.parse(move.time) >= start && Date.parse(move.time) < end)
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const initial = own[0]?.wardFrom || stay.location || stay.dischargeLocation?.ward || (stay.status === 'Active' ? record.patient.location?.ward : null);
  return [{ time: stay.start, ward: initial }, ...own.map(move => ({ time: move.time, ward: move.wardTo }))];
}

// Ward assignment is distinct from access to an individual chart through a consultation or examination.
export const canCoverWard = user => !user?.supervised && !user?.studyIds && allows(user, 'breakGlass') &&
  (user?.baseRoles || [user?.role]).some(role => ['doctor', 'resident', 'nurse', 'midwife', 'pharmacist'].includes(role));

export const medicalAccount = user => (user?.baseRoles || [user?.role]).some(role => role === 'doctor' || role === 'resident');
export function isDepartmentDoctor(user, departmentId) {
  if (!departmentId || !medicalAccount(user) || user.wardAccess === false) return false;
  // An explicit ward assignment takes precedence over a previous staff listing.
  if (user.wardId && user.wardAssigned !== false)
    return departments.some(unit => unit.id === departmentId && unit.wards.some(ward => ward.id === user.wardId));
  return departmentStaff.get(user.id)?.has(departmentId) || false;
}
export function canReadWard(user, wardId) {
  if (wardId && user?.wardCover?.wardId === wardId && canCoverWard(user)) return true;
  if (!user || user.wardAccess === false) return false;
  const department = departments.find(item => item.wards.some(ward => ward.id === wardId));
  if (!department) return false;
  if (!medicalAccount(user)) return user.wardId === wardId;
  return isDepartmentDoctor(user, department.id) || Boolean(additionalHomes.get(wardId)?.some(id => isDepartmentDoctor(user, id)));
}

export const hostDepartment = label => departments.find(unit => !unit.emergency && unit.wards.some(ward => locatedIn(label, ward)));
export function visitDepartment(visit) {
  if (visit?.type !== 'Inpatient') return;
  return visit.departmentId ? departments.find(unit => unit.id === visit.departmentId)
    : hostDepartment(visit.location?.split(' · ').at(-1));
}
export function treatingId(record) {
  const stay = record.encounters?.find(item => item.type === 'Inpatient' && item.status === 'Active');
  if (stay?.departmentId) return stay.departmentId;
  return hostDepartment(stay?.location?.split(' · ').at(-1))?.id || hostDepartment(record.patient.location?.ward)?.id;
}

// An overflow patient remains visible to their doctors without exposing the neighbouring beds.
// The ward a patient is located on, or null (e.g. a requester without a ward orders from the patient's ward).
export const wardIdOf = location => departments.flatMap(unit => unit.wards).find(item => locatedIn(location?.ward, item))?.id || null;
export function canReadWardPatient(user, record) {
  const location = record.patient.location;
  const ward = departments.flatMap(unit => unit.wards).find(item => locatedIn(location?.ward, item));
  if (!ward) return false;
  if (canReadWard(user, ward.id)) return true;
  if (!medicalAccount(user) || location.setting !== 'Inpatient') return false;
  const stay = record.encounters?.find(item => item.type === 'Inpatient' && item.status === 'Active');
  return Boolean(stay && ((user.id && stay.responsibleUserId === user.id) || isDepartmentDoctor(user, treatingId(record))));
}
// Emergency department treatment areas: each bay holds one patient; the waiting room has no bays.
// level is the care the area is equipped for (intensive, general bed, ambulatory).
export const emergencyAreas = [
  { id: 'resus', label: 'Resuscitation', level: 'Intensive', bays: ['R1', 'R2'] },
  { id: 'majors', label: 'Majors', level: 'General', bays: ['M1', 'M2', 'M3', 'M4'] },
  { id: 'minors', label: 'Minors', level: 'Ambulatory', bays: ['A1', 'A2', 'A3'] },
  // Side rooms with a door and their own toilet for patients in isolation (E2).
  { id: 'isolation', label: 'Isolation rooms', level: 'General', bays: ['I1', 'I2'] },
];
// Temporary bay IDs stay distinct even if a later shift reuses a bed name.
export function emergencyAreaFor(bay, beds = []) {
  const temporary = beds.find(bed => bed.id === bay);
  return emergencyAreas.find(area => temporary ? area.id === temporary.area : area.bays.includes(bay)) || null;
}

// Outpatient clinics and their consultation rooms.
export const clinics = [{ label: 'Internal medicine', rooms: ['Consultation 1', 'Consultation 2', 'Consultation 3'] }, { label: 'Cardiology', rooms: ['Echocardiography room'] }, { label: 'Gastroenterology', rooms: ['Endoscopy room'] }, { label: 'Nephrology', rooms: ['Nephrology consultation'] }, { label: 'Dialysis', rooms: ['Dialysis station 1', 'Dialysis station 2'] }, { label: 'Oncology', rooms: ['Oncology consultation'] }, { label: 'Orthopaedics', rooms: ['Orthopaedic consultation'] }, { label: 'General surgery', rooms: ['Surgical consultation'] }, { label: 'Obstetrics', rooms: ['Antenatal consultation'] }, { label: 'Neonatology', rooms: ['Neonatal follow-up'] }, { label: 'Psychiatry', rooms: ['Psychiatric consultation'] }];


// Sample ward floor plans. No ward plans of a real hospital were available to copy, so these follow the usual floor of a
// bed tower: rooms on both sides of a central corridor, lifts and stairs in the middle, the intensive care room the largest.
// Units are percent of the plan; a bed's x and y are its centre. Beds are named after their room: 11 in a single room,
// 17-1 and 17-2 in a shared room, INT-1 in the intensive care room.
const tenth = value => Math.round(value * 10) / 10;
function towerWard(first, statuses, { intensive = 4, shared = [2, 3], mirror = false } = {}) {
  const rooms = [{ label: 'Corridor', kind: 'corridor', x: 0, y: 38, w: 100, h: 24 }], beds = [], used = [0, 0];
  const flip = (x, width = 0) => tenth(mirror ? 100 - x - width : x);
  // Three or four beds stand in two rows.
  const columnsFor = count => count > 2 ? Math.ceil(count / 2) : count, widthFor = count => columnsFor(count) * 8.5 + 1;
  const names = (prefix, count) => Array.from({ length: count }, (_, index) => `${prefix}-${index + 1}`);
  const room = (row, label, kind, width, numbers = []) => {
    const x = used[row], y = row * 62, columns = columnsFor(numbers.length);
    used[row] += width;
    rooms.push({ label, kind, x: flip(x, width), y, w: width, h: 38 });
    numbers.forEach((number, index) => beds.push({ number, status: statuses[beds.length] || 'Available', x: flip(x + (index % columns + .5) * width / columns), y: y + (numbers.length > columns ? (index < columns ? 13 : 29) : 21) }));
  };
  for (let index = 0; index < 6; index++) room(index < 3 ? 0 : 1, '', 'patient', 10, [String(first + index)]);
  // Wider than its beds need: room for monitors and for staff at the bedside.
  room(0, 'Intensive care room', 'intensive', widthFor(intensive) + 8, names('INT', intensive));
  shared.forEach((count, index) => room(0, String(first + 6 + index), 'patient', widthFor(count), names(first + 6 + index, count)));
  if (used[0] < 100) room(0, 'Day room', 'service', 100 - used[0]);
  for (const [label, width] of [['Nurses’ station', 18], ['Lifts', 10], ['Stairs', 8], ['Treatment room', 14], ['Staff room', 12], ['Utility room', 8]]) room(1, label, 'service', width);
  return { rooms, beds };
}
// An open unit: every bed in one monitored room beside the nurses' station.
const bayWard = (label, statuses) => ({
  rooms: [{ label, kind: 'intensive', x: 0, y: 0, w: 72, h: 62 }, { label: 'Nurses’ station', kind: 'service', x: 72, y: 0, w: 28, h: 62 }, { label: 'Corridor', kind: 'corridor', x: 0, y: 62, w: 100, h: 38 }],
  beds: statuses.map((status, index) => ({ number: String(index + 1), status, x: tenth((index + .5) * 72 / statuses.length), y: 34 })),
});
// Single rooms on both sides of a corridor, one bed each, numbered 1, 2, ... (hospice rooms, delivery rooms).
const roomsWard = count => {
  const columns = Math.ceil(count / 2), width = tenth(100 / columns), cell = index => ({ x: tenth(index % columns * width), y: index < columns ? 0 : 62 });
  return {
    rooms: [...Array.from({ length: count }, (_, index) => ({ label: String(index + 1), kind: 'patient', ...cell(index), w: width, h: 38 })), { label: 'Corridor', kind: 'corridor', x: 0, y: 38, w: 100, h: 24 }],
    beds: Array.from({ length: count }, (_, index) => ({ number: String(index + 1), status: 'Available', x: tenth(cell(index).x + width / 2), y: cell(index).y ? 81 : 19 })),
  };
};
// A second medicine wing keeps enough beds for a full census and admission/transfer exercises.
function medicineWard(plan, firstRoom) {
  const rooms = plan.rooms.map(room => ({ ...room, y: tenth(room.y * .55), h: tenth(room.h * .55) }));
  const beds = plan.beds.map(bed => ({ ...bed, y: tenth(bed.y * .55) }));
  rooms.push({ label: 'Corridor', kind: 'corridor', x: 0, y: 55, w: 100, h: 8 });
  for (let room = 0; room < 3; room++) {
    const x = room * 25.5, label = String(firstRoom + room);
    rooms.push({ label, kind: 'patient', x, y: 63, w: 25.5, h: 20.9 });
    for (let index = 0; index < 6; index++) beds.push({ number: `${label}-${index + 1}`, status: 'Available', x: tenth(x + (index % 3 + .5) * 8.5), y: index < 3 ? 70.2 : 79 });
  }
  rooms.push({ label: 'Nurses’ station', kind: 'service', x: 76.5, y: 63, w: 23.5, h: 20.9 });
  for (const [index, label] of ['Treatment room', 'Staff room', 'Utility room'].entries()) rooms.push({ label, kind: 'service', x: index * 33.3, y: 83.9, w: index === 2 ? 33.4 : 33.3, h: 16.1 });
  return { rooms, beds };
}
const wardPlans = {
  '4b': medicineWard(towerWard(11, ['Available', 'Available', 'Cleaning', 'Available', 'Reserved', 'Closed']), 19),
  // The other wing of the same floor is its mirror image.
  '4a': medicineWard(towerWard(21, ['Available', 'Available', 'Cleaning', 'Reserved', 'Available', 'Closed'], { intensive: 2, shared: [2, 4], mirror: true }), 29),
  '3a': towerWard(1, ['Available', 'Cleaning', 'Available', 'Reserved', 'Available', 'Closed'], { intensive: 3, shared: [2, 4] }),
  icu: bayWard('Intensive care', ['Available', 'Available', 'Cleaning', 'Available']),
  recovery: bayWard('Recovery room', ['Available', 'Available', 'Available']),
  hospice: roomsWard(4),
  renal: roomsWard(8),
  // SIM14: four delivery rooms, eight postnatal rooms (mother and baby together) and six NICU incubator places.
  delivery: roomsWard(4),
  postnatal: roomsWard(8),
  nicu: bayWard('Incubator room', Array(6).fill('Available')),
  // SIM17: six single rooms on the paediatric ward, so a parent can stay overnight.
  paed: roomsWard(6),
  // Eight single rooms on the closed psychiatric ward.
  psych: roomsWard(8),
};
// A plan edited by a department head or an administrator ({ rooms, beds }; older saves hold only the beds) replaces the
// ward's sample plan.
// shortcut: one copy per process, set from every workspace the server builds and the browser receives; pass the layouts
// as an argument to getWardBeds if one process ever serves two databases at the same time.
let savedLayouts = {};
export const useWardLayouts = layouts => { savedLayouts = layouts || {}; };
export const wardLayout = (wardId, layouts = savedLayouts) => {
  const saved = layouts[wardId], source = wardPlans[wardId]?.beds || [];
  if (!saved) return source;
  if (!Array.isArray(saved)) return saved.beds;
  const legacyCount = { '4b': 15, '4a': 14 }[wardId];
  if (saved.length !== legacyCount) return saved;
  // Old saved plans cover one wing; retain its edits while fitting it above the new wing.
  return [...saved.map(bed => ({ ...bed, y: tenth(bed.y * .55) })), ...source.slice(legacyCount).filter(bed => !saved.some(item => item.number === bed.number))];
};
// SIM16: a staff unit such as Radiology has no beds, so bed, admission, transfer, kitchen and capacity lists leave it out.
// The emergency department stays: its bays are not ward beds.
export const bedDepartments = () => departments.map(department => department.emergency ? department
  : { ...department, wards: department.wards.filter(ward => wardLayout(ward.id).length) }).filter(department => department.wards.length);
export const hasBeds = wardId => bedDepartments().some(department => department.wards.some(ward => ward.id === wardId));
export const wardRooms = wardId => savedLayouts[wardId]?.rooms || wardPlans[wardId]?.rooms || [];
// Room kinds and the names the plan editor gives them.
export const roomKinds = ['patient', 'intensive', 'service', 'corridor'];
export const roomKindLabels = { patient: 'Patient room', intensive: 'Intensive care room', service: 'Service room', corridor: 'Corridor' };
// A bed name: letters and digits with at most one hyphen, like 12, 4-1 or INT-2.
// A bed's NFC tag holds a link to the bed, never a patient: tapping it opens EHIS at whoever lies there now (openLink in app.js).
// A renamed bed needs its tag written again.
export const bedTagLink = (base, wardId, number) => `${base}#${new URLSearchParams({ ward: wardId, bed: number })}`;
export function bedTagOf(link, base) {
  try {
    const url = new URL(link), params = new URLSearchParams(url.hash.slice(1));
    return url.origin === new URL(base).origin && params.get('ward') && params.get('bed') ? { ward: params.get('ward'), bed: params.get('bed') } : null;
  } catch { return null; }
}
export const validBedName = name => typeof name === 'string' && name.length <= 8 && /^[A-Za-z0-9]+(-[A-Za-z0-9]+)?$/.test(name);

const statuses = ['Occupied', 'Available', 'Cleaning', 'Reserved', 'Closed'];
// Statuses a department head or administrator can give a free bed; Occupied follows patient locations.
export const settableBedStatuses = ['Available', 'Cleaning', 'Reserved', 'Closed'];
export const bedStatusDescription = {
  Available: 'Ready for admission',
  Cleaning: 'Turnover in progress',
  Reserved: 'Held for an expected admission',
  Closed: 'Unavailable for allocation',
};
const bedKey = value => String(value || '').replace(/^bed\s*/i, '');

export function findBed(bedId) {
  for (const department of departments) for (const ward of department.wards) {
    const bed = wardLayout(ward.id).find(item => `${ward.id}-${item.number}` === bedId);
    if (bed) return { department, ward, number: bed.number };
  }
  return null;
}

// `overrides` maps bed ids to statuses saved by department heads and administrators.
export function getWardBeds(wardId, records, overrides = {}) {
  const ward = wardById(wardId) || { id: wardId, label: wardId };
  return wardLayout(wardId).map(({ number, status: fixtureStatus, x, y, temporary }) => {
    const status = overrides[`${wardId}-${number}`] || fixtureStatus;
    const patient = records.find(({ patient }) => patient.location.setting === 'Inpatient'
      && locatedIn(patient.location.ward, ward)
      && bedKey(patient.location.bed) === number)?.patient;
    return { id: `${wardId}-${number}`, number, ...(temporary ? { temporary } : {}), label: `Bed ${number}`, status: patient ? 'Occupied' : status, x, y, ...(patient ? { patient } : {}) };
  });
}

// Beds a patient may move to: free and ready for admission, or the bed the patient already occupies.
export const bedChoices = (wardId, records, patientId, overrides = {}) => getWardBeds(wardId, records, overrides).filter(bed => bed.patient ? bed.patient.id === patientId : bed.status === 'Available');

// The ward identifies its department. Keep both names searchable in one list.
// The ward view of a unit without beds (Radiology) opens the first ward, unless the user can draw the unit's plan.
export const viewableWard = (wardId, user) => hasBeds(wardId) || canManageBeds(user, departments.find(item => item.wards.some(ward => ward.id === wardId))?.id) ? wardId : bedDepartments()[0]?.wards[0]?.id;
// A ward without beds is offered when it is already chosen, or to a bed manager so they can draw its plan.
export function wardPicker(id, wardId, label = 'Ward', user = null) {
  const groups = departments.map(department => {
    const alias = department.emergency ? ` (${h(t('ED'))})` : '';
    const wards = department.wards.filter(ward => ward.id === wardId || hasBeds(ward.id) || canManageBeds(user, department.id));
    return wards.length ? `<optgroup label="${r(department.label)}${alias}">${selectOptions(wards.map(ward => [ward.id, ward.label]), wardId, r)}</optgroup>` : '';
  }).join('');
  const profile = id === 'profile-ward' && !user?.wardId;
  const empty = profile || !wardId ? `<option value="">${h(profile ? t('No default ward') : t('Choose a ward'))}</option>` : '';
  return `<span class="select-wrap"><select id="${h(id)}" aria-label="${h(t(label))}" data-searchable ${profile ? '' : 'required'} ${id === 'ward-filter' ? 'data-revert-on-blur' : ''}>${empty}${groups}</select></span>`;
}

export function wardHeading(wardId, { occupied, total, patients, user = null }, actions = '') {
  const patientCount = patients == null ? '' : `<span><strong>${patients}</strong> ${h(t(patients === 1 ? 'patient' : 'patients'))} · </span>`;
  const label = wardId === 'ed' ? t('bays occupied') : t('beds occupied');
  return pageHeading(h(t('Ward beds')), `<div class="row wrap ward-heading">
      <div class="ward-switch">${wardPicker('ward-filter', wardId, 'Ward', user)}${icon('chevronDown')}</div>
      <div class="ward-occupancy">${patientCount}<span><strong>${occupied}/${total}</strong> ${h(label)}</span></div>
    </div>`, actions);
}

export const inpatientHeading = (wardId, beds, user = null) => wardHeading(wardId, {
  occupied: beds.filter(bed => bed.status === 'Occupied').length, total: beds.length, user,
});

export const canPlacePatient = user => ['doctor', 'resident', 'nurse'].includes(user?.role) &&
  allows(user, 'editPatient') && fieldAccessLevel(user, 'location') === 'write';

// The ward's floor plan or its patient list. Everyone may look at every ward; a patient outside the person's care (the
// server withholds that chart, `restricted`) shows only as an occupied bed. decorate(bed, ward, masked) gives a bed's
// marks and details (r5 bed profiles, bookings, planned discharge); extraModes adds view buttons; canOpen is false in
// workspaces without patient charts; edit lets a bed manager rename and move beds.
export function renderWardWorkspace({ records, patientId, departmentId, wardId, mode, h, bedStatuses = {}, user = null, decorate = () => ({}), service = () => ({}), waitInfo = () => ({}), capacity = () => '', extraModes = '', canOpen = true, edit = false }) {
  const department = departments.find(item => item.id === departmentId) || departments[0];
  const ward = department.wards.find(item => item.id === wardId) || department.wards[0];
  const beds = getWardBeds(ward.id, records, bedStatuses);
  const wardVisible = !user || canReadWard(user, ward.id);
  const manage = canManageBeds(user, department.id), editing = edit && manage && !department.emergency;
  const hidden = new Set(records.filter(item => item.restricted || item.wardRestricted ||
    (user && !wardVisible && !canReadWardPatient(user, item))).map(item => item.patient.id));
  const anonymous = new Set(records.filter(item => item.wardRestricted).map(item => item.patient.id));
  const masked = bed => Boolean(bed.patient) && hidden.has(bed.patient.id);
  const ageSex = patient => t('{age} years · {sex}', { age: patient.age, sex: recordText(patient.sex) });
  const openMasked = bed => `data-patient="${h(bed.patient.id)}" data-anonymous aria-label="${h(t('Open the chart of the patient in {bed}', { bed: recordText(bed.label) }))}"`;
  const counts = Object.fromEntries(statuses.map(status => [status, beds.filter(bed => bed.status === status).length]));
  const inpatientBeds = beds.filter(bed => bed.patient);
  const awaiting = records.filter(({ patient }) => patient.location.setting === 'Inpatient' && locatedIn(patient.location.ward, ward) &&
    !beds.some(bed => bed.number === bedKey(patient.location.bed))).map(({ patient }) => {
    const bed = { patient, label: 'Awaiting bed allocation' };
    const info = masked(bed) || !canOpen ? {} : waitInfo(patient.id);
    return { ...bed, ...info };
  }).sort((a, b) => (a.priority ?? 4) - (b.priority ?? 4) ||
    (Number.isFinite(a.since) ? a.since : Infinity) - (Number.isFinite(b.since) ? b.since : Infinity));
  const planActions = `${manage && !department.emergency && mode !== 'list' ? `<button class="secondary-button" data-plan-edit aria-pressed="${editing}">${icon(editing ? 'check' : 'edit')}${h(t(editing ? 'Finish editing' : 'Edit plan'))}</button>` : ''}${editing && mode !== 'list' ? `${addButton('Add room', `data-room-add="${h(ward.id)}"`)}${addButton('Add bed', `data-bed-add="${h(ward.id)}"`)}` : ''}`;
  const counters = `<div class="ward-counters row wrap" aria-label="${t('Bed availability')}">${statuses.map(status => `<span class="badge ${status === 'Available' ? 'teal' : status === 'Occupied' ? '' : 'neutral'}">${t(status)} ${counts[status]}</span>`).join('')}</div>`;
  const marker = bed => {
    const hide = masked(bed), shown = bed.patient && !hide, selected = shown && bed.patient.id === patientId;
    const { marks = '', details = '' } = decorate(bed, ward, hide);
    const allocation = service(ward, bed, hide);
    const who = shown ? bed.patient.name : t(bed.status);
    const away = shown && bed.patient.location.away ? t('Temporarily in {place}', { place: recordText(bed.patient.location.away.place) }) : '';
    const about = [recordText(bed.label), who, allocation.title, shown ? ageSex(bed.patient) : hide ? t('Not your patient') : t(bedStatusDescription[bed.status]), away, selected ? t('Selected patient') : '', details].filter(Boolean).join(' · ');
    const attributes = `class="bed ${h(bed.status.toLowerCase())}${selected ? ' selected' : ''}${hide ? ' masked' : ''}${allocation.muted ? ' service-muted' : ''}" data-left="${h(bed.x)}" data-top="${h(bed.y)}" title="${h(about)}"`;
    const content = `<span class="bed-number">${h(bed.number)}${allocation.tag ? ` <small class="service-tag${allocation.outside ? ' outside' : ''}">${h(allocation.tag)}</small>` : ''}</span><strong>${h(who)}</strong>${marks || away ? `<span class="bed-marks" aria-hidden="true">${h([away ? '⇢ ' + recordText(bed.patient.location.away.place) : '', marks].filter(Boolean).join(' '))}</span>` : ''}`;
    if (editing) return `<button ${attributes} data-bed-place="${h(bed.id)}" data-bed-info="${h(bed.id)}" aria-label="${h(t('Rename or move {bed}', { bed: recordText(bed.label) }))}">${content}</button>`;
    if (!bed.patient) return `<button ${attributes} data-bed-info="${h(bed.id)}" ${bed.status === 'Available' ? `data-bed-drop="${h(bed.id)}"` : ''} aria-label="${h(about)}">${content}</button>`;
    if (!canOpen || anonymous.has(bed.patient.id) || (!wardVisible && hide)) return `<div ${attributes}>${content}</div>`;
    if (!wardVisible) return `<button ${attributes} data-patient="${h(bed.patient.id)}">${content}</button>`;
    return hide ? `<button ${attributes} ${openMasked(bed)}>${content}</button>`
      : `<button ${attributes} data-patient="${h(bed.patient.id)}" draggable="true" data-bed-drag="${h(bed.patient.id)}" aria-label="${h(`${t('Open {name} chart', { name: bed.patient.name })} · ${about}`)}">${content}</button>`;
  };
  const rooms = wardRooms(ward.id);
  const help = editing ? 'Drag a bed or a room to move it, or a room’s corner to resize it; it lines up with nearby beds and walls. Select a bed or a room to rename, retype or remove it.' : canOpen && wardVisible ? 'Select a patient to open the chart, or a free bed for its details. Drag a patient onto an available bed, or use Move to another bed in the patient list.' : 'Select a free bed for its details.';
  const maskedHelp = 'Beds outside your care show occupancy only.';
  const roomTile = (room, index) => {
    const attributes = `class="floor-room ${h(room.kind)}" data-left="${h(room.x)}" data-top="${h(room.y)}" data-width="${h(room.w)}" data-height="${h(room.h)}"`, name = room.label ? `<span>${h(t(room.label))}</span>` : '';
    return editing ? `<button type="button" ${attributes} data-room="${h(`${ward.id}|${index}`)}" aria-label="${h(t('Change room {room}', { room: room.label ? t(room.label) : t(roomKindLabels[room.kind]) }))}">${name}<span class="room-resize" aria-hidden="true"></span></button>` : `<div ${attributes}>${name}</div>`;
  };
  const map = rooms.length || beds.length || editing ? `<div class="floor-scroll${department.id === 'medicine' ? ' medicine' : ''}"><div class="floor-plan${editing ? ' editing' : ''}" role="group" aria-label="${h(t('Floor plan of {ward}', { ward: recordText(ward.label) }))}">${rooms.map(roomTile).join('')}${beds.map(marker).join('')}</div></div><p class="floor-help small muted">${h(t(help))}${beds.some(masked) ? ' ' + h(t(maskedHelp)) : ''}</p>`
    : `<p class="empty">${h(t('This unit has no ward plan.'))}</p>`;
  const patientCell = bed => {
    const { patient } = bed;
    if (masked(bed)) return `${canOpen && wardVisible && !anonymous.has(bed.patient.id) ? `<button ${openMasked(bed)}>${h(t('Open chart'))}</button>` : h(bed.id ? t('Occupied') : t('Awaiting bed allocation'))}<p class="muted small">${h(t('Not your patient'))}</p>`;
    const allocation = service(ward, bed, false);
    return `${canOpen ? `<button data-patient="${h(patient.id)}" aria-label="${h(t('Open {name} chart', { name: patient.name }))}">${h(patient.name)}</button>` : h(patient.name)}<p class="muted small">${h(ageSex(patient))}${allocation.title ? ' · ' + h(allocation.title) : ''}${patient.location.away ? ' · ' + h(t('Temporarily in {place}', { place: recordText(patient.location.away.place) })) : ''}</p>`;
  };
  // A keyboard alternative to dragging: a patient awaiting a bed chooses one of the free beds (beds.js).
  // A placed patient moves the same way (WT3), so moving never needs dragging.
  const canPlace = canOpen && wardVisible && canPlacePatient(user);
  const chooseBed = bed => canPlace && !masked(bed) ? `<button class="text-button" data-bed-choose="${h(`${ward.id}|${bed.patient.id}`)}">${h(t(bed.id ? 'Move to another bed' : 'Choose bed'))}</button>` : '';
  const waitingRow = bed => {
    const hide = masked(bed), allocation = service(ward, bed, hide);
    const tags = [bed.triage, ...(bed.requirements || [])].filter(Boolean).map(tag => `<span class="badge amber">${h(tag)}</span>`).join('');
    const details = mode === 'list' && !hide ? `<span class="small muted">${h([bed.patient.clinician, bed.patient.id].filter(Boolean).join(' · '))}</span>` : '';
    return `<div class="bed-queue-row${allocation.muted ? ' service-muted' : ''}">
      <div class="bed-queue-person">${patientCell(bed)}${details}${tags}</div>
      <div class="bed-queue-actions"><span class="small">${h(bed.wait || '')}</span>${chooseBed(bed)}</div></div>`;
  };
  const preview = 3;
  const more = awaiting.length > preview ? `<details data-queue-ward="${h(ward.id)}"><summary>${icon('chevronDown')}<span>${h(t('Show all {count} patients', { count: awaiting.length }))}</span><span>${h(t('Show fewer patients'))}</span></summary>${awaiting.slice(preview).map(waitingRow).join('')}</details>` : '';
  const queue = awaiting.length ? `<section class="bed-queue" aria-label="${h(t('Awaiting bed allocation'))}"><h3>${h(t('Patients awaiting bed allocation'))}</h3>${awaiting.slice(0, preview).map(waitingRow).join('')}${more}</section>` : '';
  const list = inpatientBeds.length ? `<div class="table-scroll"><table><thead><tr><th>${t('Bed')}</th><th>${t('Patient')}</th><th>${t('Status')}</th><th>${t('Responsible clinician')}</th><th>${t('Record')}</th></tr></thead><tbody>${inpatientBeds.map(bed => `<tr class="patient-row${service(ward, bed, masked(bed)).muted ? ' service-muted' : ''}"><td><button class="text-button" data-bed-info="${h(bed.id)}" aria-label="${h(t('Details of {bed}', { bed: recordText(bed.label) }))}">${h(recordText(bed.label))}</button></td><td>${patientCell(bed)}</td><td><span class="badge">${t('Occupied')}</span>${chooseBed(bed)}</td><td>${masked(bed) ? '—' : h(bed.patient.clinician)}</td><td>${masked(bed) ? '—' : h(bed.patient.id)}</td></tr>`).join('')}</tbody></table></div>`
    : awaiting.length ? '' : `<p class="empty">${h(t('No patients are currently assigned to {ward}.', { ward: recordText(ward.label) }))}</p>`;
  const allocation = editing ? '' : capacity(ward.id, planActions);
  const toolbar = planActions && !allocation ? `<div class="panel-body row wrap">${planActions}</div>` : '';
  const content = mode === 'list' ? allocation + list : toolbar + map + allocation;
  return `${inpatientHeading(ward.id, beds, user)}<section class="panel"><div class="panel-header wrap">${counters}<div class="segmented"><button data-ward="map" aria-pressed="${mode !== 'list'}">${t('Ward layout')}</button><button data-ward="list" aria-pressed="${mode === 'list'}">${t('Patient list')}</button>${extraModes}</div></div>${queue}${content}<div class="patient-list-note spread wrap"><span>${h(recordText(department.label))} · ${h(recordText(ward.label))}.${manage ? ' ' + h(t('You can change the status of free beds in this department.')) : ''}</span>${canOpen ? `<button class="text-button" data-action="all-patients">${t('All patients')}</button>` : ''}</div></section>`;
}
