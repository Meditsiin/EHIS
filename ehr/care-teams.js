import { departments } from './wards.js';
import { allows, isCareAssistant } from './permissions.js';
import { additionalMedicineDoctors, sparseWardPatients } from './demo-ward-data.js';
// Staff directory, care teams and patient assignments shared by the browser and the API.
export const staffRoles = ['doctor', 'nurse', 'midwife', 'resident', 'student', 'physiotherapist', 'laboratory', 'radiologist', 'radiographer', 'pharmacist', 'care-assistant', 'speech-therapist', 'occupational-therapist', 'dietitian', 'social-worker', 'psychologist', 'addiction-counsellor'];

// wardId: the unit a person works on, which also assigns them its patients. Hospital-wide roles (consultants, infection
// control, wound care, laboratory, records, theatre anaesthesia, the night resident) have none.
export const staff = [
  { id: 'demo-andres', name: 'Andres Mägi', role: 'doctor', admin: true, wardId: '4b' },
  { id: 'demo-siim', name: 'Siim Pärn', role: 'doctor', headOf: 'medicine', specialty: 'Infectious diseases' },
  { id: 'demo-eleri', name: 'Eleri Raud', role: 'doctor', wardId: '4b' },
  ...additionalMedicineDoctors,
  { id: 'demo-jaana', name: 'Jaana Ilves', role: 'nurse' },
  // The oncology day-unit nurse: today's oncology clinic patients are hers (outpatient bookings by clinic).
  { id: 'demo-piret', name: 'Piret Nõmm', role: 'nurse', specialty: 'Oncology' },
  { id: 'demo-rasmus', name: 'Rasmus Kuusk', role: 'resident' },
  { id: 'demo-kai', name: 'Kai Tamm', role: 'student' },
  { id: 'demo-katrin', name: 'Katrin Rand', role: 'physiotherapist' },
  { id: 'demo-anneli', name: 'Anneli Kõiv', role: 'laboratory' },
  { id: 'demo-indrek', name: 'Indrek Lill', role: 'radiologist', wardId: 'radiology-unit' },
  // The ward pharmacist of Ward 4B: medication review of the ward's patients without a reason per chart.
  { id: 'demo-apteek', name: 'Kadri Kask', role: 'pharmacist', wardId: '4b' },
  // Emergency department staff: their unit (wardId) is the ED until they choose another in their profile.
  { id: 'demo-mari', name: 'Mari Kask', role: 'doctor', wardId: 'ed' },
  { id: 'demo-toomas', name: 'Toomas Lepp', role: 'nurse', wardId: 'ed' },
  // W10: the operating room manager (head of surgery) and an anaesthetist, who approves operations.
  { id: 'demo-mart', name: 'Mart Kask', role: 'doctor', headOf: 'surgery', wardId: '3a' },
  { id: 'demo-liis', name: 'Liis Saar', role: 'doctor', specialty: 'Anaesthesiology' },
  // SIM14 Women's clinic and neonatology. A midwife works as a nurse (role) and holds the midwife role (roles).
  // Appended so the demo sign-in codes of earlier accounts (by list position) stay the same.
  { id: 'demo-helenorg', name: 'Helen Org', role: 'doctor', wardId: 'delivery', specialty: 'Obstetrics' },
  { id: 'demo-marko', name: 'Marko Ilves', role: 'doctor', wardId: 'nicu', specialty: 'Neonatology' },
  { id: 'demo-maret', name: 'Maret Lill', role: 'nurse', roles: ['midwife'], wardId: 'delivery' },
  // Also the antenatal clinic midwife: her specialty is the clinic, so its bookings are her patients.
  { id: 'demo-epp', name: 'Epp Rand', role: 'nurse', roles: ['midwife'], wardId: 'delivery', specialty: 'Obstetrics' },
  { id: 'demo-tiina', name: 'Tiina Kuld', role: 'nurse', roles: ['midwife'], wardId: 'postnatal' },
  { id: 'demo-renal-nurse', name: 'Kaire Kivi', role: 'nurse', wardId: 'renal' },
  { id: 'demo-kertu', name: 'Kertu Mets', role: 'nurse', wardId: 'nicu' },
  { id: 'demo-registrar', name: 'Kaja Kivi', role: 'registrar', wardId: '4b' },
  { id: 'demo-assistant', name: 'Reet Talu', role: 'ward-assistant', wardId: '4b' },
  { id: 'demo-billing', name: 'Pille Palm', role: 'billing', wardId: '4b' },
  // SIM16 geriatric MDT. Appended so earlier demo sign-in codes keep their positions.
  { id: 'demo-nightnurse', name: 'Anu Saar', role: 'nurse', wardId: '4b' },
  { id: 'demo-hooldaja', name: 'Malle Jõe', role: 'care-assistant', wardId: '4b' },
  { id: 'demo-radiographer', name: 'Toivo Rebane', role: 'radiographer', wardId: 'radiology-unit' },
  { id: 'demo-infection-nurse', name: 'Signe Laur', role: 'nurse', specialty: 'Infection control' },
  { id: 'demo-wound-nurse', name: 'Ülle Puu', role: 'nurse', specialty: 'Wound care' },
  // Allied health works as a physiotherapist (role) and holds its own discipline's role (roles), as midwives do with nursing.
  { id: 'demo-slt', name: 'Kristel Nurm', role: 'physiotherapist', roles: ['speech-therapist'] },
  { id: 'demo-ot', name: 'Mari-Liis Hein', role: 'physiotherapist', roles: ['occupational-therapist'] },
  { id: 'demo-dietitian', name: 'Liina Põder', role: 'physiotherapist', roles: ['dietitian'] },
  { id: 'demo-social', name: 'Heli Kuusik', role: 'physiotherapist', roles: ['social-worker'] },
  // SIM17 major incident. Appended so earlier demo sign-in codes keep their positions.
  { id: 'demo-ed-triage', name: 'Kristjan Aas', role: 'nurse', wardId: 'ed' },
  { id: 'demo-or-nurse', name: 'Siret Mänd', role: 'nurse', wardId: 'recovery' },
  { id: 'demo-icu-nurse', name: 'Kärt Laas', role: 'nurse', wardId: 'icu' },
  { id: 'demo-intensivist', name: 'Priit Kallas', role: 'doctor', wardId: 'icu', specialty: 'Anaesthesiology' },
  // Ward 3A puts the orthopaedic surgeon in the surgery department, so he sees Operations.
  { id: 'demo-ortho', name: 'Tarmo Vaino', role: 'doctor', wardId: '3a', specialty: 'Orthopaedics' },
  { id: 'demo-paed', name: 'Kaisa Lepik', role: 'doctor', wardId: 'paed', specialty: 'Paediatrics' },
  { id: 'demo-paed-nurse', name: 'Laura Pihl', role: 'nurse', wardId: 'paed' },
  { id: 'demo-3a-nurse', name: 'Ene Mõttus', role: 'nurse', wardId: '3a' },
  // The head nurse manages her department's beds (an extra right), but is no department head: she neither admits nor prescribes.
  { id: 'demo-headnurse', name: 'Evelin Vaher', role: 'nurse', wardId: '3a', grants: ['manageBeds'] },
  { id: 'demo-records', name: 'Merike Tali', role: 'records-office' },
  // Psychiatry and its ED sitter. Appended so earlier demo sign-in codes keep their positions.
  { id: 'demo-ed-sitter', name: 'Tiiu Kaasik', role: 'care-assistant', wardId: 'ed' },
  { id: 'demo-psychiatrist', name: 'Margit Ots', role: 'doctor', wardId: 'psych', specialty: 'Psychiatry' },
  { id: 'demo-psych-resident', name: 'Joosep Kull', role: 'resident', wardId: 'psych', specialty: 'Psychiatry' },
  { id: 'demo-psych-nurse', name: 'Annika Roos', role: 'nurse', wardId: 'psych' },
  { id: 'demo-psych-nightnurse', name: 'Valdo Pärtel', role: 'nurse', wardId: 'psych' },
  { id: 'demo-psychologist', name: 'Kristi Allik', role: 'physiotherapist', roles: ['psychologist'], wardId: 'psych' },
  { id: 'demo-addiction', name: 'Aivar Sarapuu', role: 'physiotherapist', roles: ['addiction-counsellor'], wardId: 'psych' },
  // The privacy officer reviews access logs and privacy requests without opening charts.
  { id: 'demo-privacy', name: 'Kristiina Vahter', role: 'auditor' },
];

// These fictional staff previously relied on the organisation's first ward for the 4B scenarios.
// Keep their ward as a seed only, behind existing profile and administrator choices.
export const seedWardAssignments = new Map([
  'demo-jaana', 'demo-piret', 'demo-kai', 'demo-katrin', 'demo-slt', 'demo-ot', 'demo-dietitian', 'demo-social',
].map(id => [id, '4b']));

// Fixtures; saved rows with the same id or patientId replace them.
export const seedTeams = [
  { id: 'TEAM-MED-A', name: 'Medicine team A', memberIds: ['demo-andres', 'demo-rasmus', 'demo-kai'] },
  { id: 'TEAM-MED-B', name: 'Medicine team B', memberIds: ['demo-siim'] },
  // wardId: the ward's nursing team, which takes every patient admitted to that ward (SIM12 1N2).
  { id: 'TEAM-4B-NURSING', name: 'Ward 4B nursing', memberIds: ['demo-jaana', 'demo-nightnurse'], wardId: '4b' },
  { id: 'TEAM-MED-C', name: 'Medicine team C · Ward 4B', memberIds: ['demo-helen', 'demo-jaan', 'demo-kristi'] },
  { id: 'TEAM-MED-D', name: 'Medicine team D · Ward 4A', memberIds: ['demo-anu', 'demo-peeter', 'demo-merle'] },
  { id: 'TEAM-MED-E', name: 'Medicine team E · Ward 4A', memberIds: ['demo-mihkel', 'demo-sirje', 'demo-oliver'] },
  { id: 'TEAM-DELIVERY-MIDWIVES', name: 'Delivery unit midwives', memberIds: ['demo-maret', 'demo-epp'], wardId: 'delivery' },
  { id: 'TEAM-POSTNATAL-MIDWIVES', name: 'Postnatal ward midwives', memberIds: ['demo-tiina'], wardId: 'postnatal' },
  { id: 'TEAM-NICU-NURSING', name: 'NICU nursing', memberIds: ['demo-kertu'], wardId: 'nicu' },
  { id: 'TEAM-ICU-NURSING', name: 'ICU nursing', memberIds: ['demo-icu-nurse'], wardId: 'icu' },
  { id: 'TEAM-3A-NURSING', name: 'Ward 3A nursing', memberIds: ['demo-3a-nurse'], wardId: '3a' },
  { id: 'TEAM-PAED-NURSING', name: 'Paediatric ward nursing', memberIds: ['demo-paed-nurse'], wardId: 'paed' },
  { id: 'TEAM-PSYCH-NURSING', name: 'Psychiatric ward nursing', memberIds: ['demo-psych-nurse', 'demo-psych-nightnurse'], wardId: 'psych' },
];
export const seedAssignments = [
  { patientId: 'DEMO-2048', teamIds: ['TEAM-MED-A', 'TEAM-4B-NURSING'], staffIds: ['demo-katrin'] },
  { patientId: 'DEMO-2051', teamIds: ['TEAM-MED-A', 'TEAM-4B-NURSING'], staffIds: [] },
  { patientId: 'DEMO-2062', teamIds: [], staffIds: ['demo-eleri'] },
  ...sparseWardPatients.map(({ patient, teamId }) => ({ patientId: patient.id, teamIds: [teamId], staffIds: [] })),
];

const overlay = (seed, saved, key) => [...seed.map(item => saved.find(row => row[key] === item[key]) || item), ...saved.filter(row => !seed.some(item => item[key] === row[key]))];
export const mergeTeams = (saved = []) => overlay(seedTeams, saved, 'id');
export const mergeAssignments = (saved = []) => overlay(seedAssignments, saved, 'patientId');

const assignmentIndexes = new WeakMap();
export function assignmentFor(patientId, assignments) {
  // Server snapshots are immutable. Browser lists can still change in place.
  if (Object.isFrozen(assignments) && !assignmentIndexes.has(assignments)) {
    assignmentIndexes.set(assignments, new Map(assignments.map(item => [item.patientId, item])));
  }
  const index = assignmentIndexes.get(assignments);
  return (index ? index.get(patientId) : assignments.find(item => item.patientId === patientId)) || { patientId, teamIds: [], staffIds: [] };
}

// Everyone caring for a patient: members of the assigned teams plus individually assigned staff.
export function careTeamFor(patientId, { teams, assignments }) {
  const assignment = assignmentFor(patientId, assignments);
  if (!assignment.teamIds.length && !assignment.staffIds.length) return [];
  const ids = new Set([...teams.filter(team => assignment.teamIds.includes(team.id)).flatMap(team => team.memberIds), ...assignment.staffIds]);
  return staff.filter(person => ids.has(person.id));
}

// The nurse a patient's task goes to by default: prefer a nurse on the physical ward, then the wider care team (IX3, SO7).
export function defaultNurse(candidates, record, context) {
  // SIM16: care assistants and supervised students are never the patient's nurse.
  const nurses = candidates.filter(person => !isCareAssistant(person) && !person.supervised);
  const team = record ? careTeamFor(record.patient.id, context).map(person => person.id) : [];
  const wardId = departments.flatMap(unit => unit.wards).find(ward => ward.label === record?.patient.location?.ward)?.id;
  const local = wardId ? nurses.filter(person => person.wardId === wardId) : [];
  return local.find(person => team.includes(person.id)) || local[0] || nurses.find(person => team.includes(person.id)) || null;
}
export function patientIdsOf(staffId, context) {
  if (!staff.some(person => person.id === staffId)) return [];
  const teams = new Set(context.teams.filter(team => team.memberIds.includes(staffId)).map(team => team.id));
  return context.assignments.filter(item => item.staffIds.includes(staffId) || item.teamIds.some(id => teams.has(id))).map(item => item.patientId);
}

// Doctors see any colleague's list; nurses and residents see colleagues who share a team; students see only their own.
export function canViewPatientsOf(viewerId, targetId, teams) {
  const viewer = staff.find(person => person.id === viewerId);
  if (!viewer || !staff.some(person => person.id === targetId)) return false;
  if (viewerId === targetId || viewer.role === 'doctor') return true;
  return viewer.role !== 'student' && teams.some(team => team.memberIds.includes(viewerId) && team.memberIds.includes(targetId));
}

// Access beyond the clinical role: administrators manage organisation settings and staff access;
// a department head manages the beds of that department. Administrators may manage every department's beds.
export const isAdmin = user => user?.admin === true;
export const headsDepartment = (user, departmentId) => isAdmin(user) || (Boolean(departmentId) && user?.headOf === departmentId);
// SIM17: a bed manager (right manageBeds, e.g. the head nurse) manages the beds of her own unit's department, without heading it.
export const canManageBeds = (user, departmentId) => headsDepartment(user, departmentId) || (Boolean(departmentId) && allows(user, 'manageBeds') &&
  departments.some(department => department.id === departmentId && department.wards.some(ward => ward.id === user?.wardId)));
// Ward nurses also release a bed whose cleaning is done (Cleaning → Available).
export const canFinishCleaning = (user, departmentId) => canManageBeds(user, departmentId) || user?.role === 'nurse';

// Doctors and nurses edit teams and assignments; residents and students read them.
export const canManageCare = user => allows(user, 'manageCare');
// Doctors and residents prescribe; nurses also record what a patient takes at home. Students only read.
export const canPrescribe = user => allows(user, 'prescribe');
export const canRecordHomeMedication = user => allows(user, 'recordHomeMedication');
export const canAdminister = user => allows(user, 'administer');
