import { allows } from './permissions.js';
import { additionalMedicineDoctors, sparseWardPatients } from './demo-ward-data.js';
// Staff directory, care teams and patient assignments shared by the browser and the API.
export const staffRoles = ['doctor', 'nurse', 'resident', 'student', 'physiotherapist', 'laboratory', 'radiologist', 'pharmacist'];

export const staff = [
  { id: 'demo-andres', name: 'Andres Mägi', role: 'doctor', admin: true },
  { id: 'demo-siim', name: 'Siim Pärn', role: 'doctor', headOf: 'medicine', specialty: 'Infectious diseases' },
  { id: 'demo-eleri', name: 'Eleri Raud', role: 'doctor' },
  ...additionalMedicineDoctors,
  { id: 'demo-jaana', name: 'Jaana Ilves', role: 'nurse' },
  // The oncology day-unit nurse: today's oncology clinic patients are hers (outpatient bookings by clinic).
  { id: 'demo-piret', name: 'Piret Nõmm', role: 'nurse', specialty: 'Oncology' },
  { id: 'demo-rasmus', name: 'Rasmus Kuusk', role: 'resident' },
  { id: 'demo-kai', name: 'Kai Tamm', role: 'student' },
  { id: 'demo-katrin', name: 'Katrin Rand', role: 'physiotherapist' },
  { id: 'demo-anneli', name: 'Anneli Kõiv', role: 'laboratory' },
  { id: 'demo-indrek', name: 'Indrek Lill', role: 'radiologist' },
  // The ward pharmacist of Ward 4B: medication review of the ward's patients without a reason per chart.
  { id: 'demo-apteek', name: 'Kadri Kask', role: 'pharmacist', wardId: '4b' },
  // Emergency department staff: their unit (wardId) is the ED until they choose another in their profile.
  { id: 'demo-mari', name: 'Mari Kask', role: 'doctor', wardId: 'ed' },
  { id: 'demo-toomas', name: 'Toomas Lepp', role: 'nurse', wardId: 'ed' },
  // W10: the operating room manager (head of surgery) and an anaesthetist, who approves operations.
  { id: 'demo-mart', name: 'Mart Kask', role: 'doctor', headOf: 'surgery' },
  { id: 'demo-liis', name: 'Liis Saar', role: 'doctor', specialty: 'Anaesthesiology' },
];

// Fixtures; saved rows with the same id or patientId replace them.
export const seedTeams = [
  { id: 'TEAM-MED-A', name: 'Medicine team A', memberIds: ['demo-andres', 'demo-rasmus', 'demo-kai'] },
  { id: 'TEAM-MED-B', name: 'Medicine team B', memberIds: ['demo-siim'] },
  // wardId: the ward's nursing team, which takes every patient admitted to that ward (SIM12 1N2).
  { id: 'TEAM-4B-NURSING', name: 'Ward 4B nursing', memberIds: ['demo-jaana'], wardId: '4b' },
  { id: 'TEAM-MED-C', name: 'Medicine team C · Ward 4B', memberIds: ['demo-helen', 'demo-jaan', 'demo-kristi'] },
  { id: 'TEAM-MED-D', name: 'Medicine team D · Ward 4A', memberIds: ['demo-anu', 'demo-peeter', 'demo-merle'] },
  { id: 'TEAM-MED-E', name: 'Medicine team E · Ward 4A', memberIds: ['demo-mihkel', 'demo-sirje', 'demo-oliver'] },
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

// The nurse a patient's task goes to by default: one on the care team, else one working on the patient's ward (IX3, SO7).
export function defaultNurse(nurses, record, context) {
  const team = record ? careTeamFor(record.patient.id, context).map(person => person.id) : [], wardId = String(record?.patient.location?.ward || '').replace(/^ward\s*/i, '').toLowerCase();
  return nurses.find(person => team.includes(person.id)) || nurses.find(person => wardId && person.wardId === wardId) || null;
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
export const canManageBeds = (user, departmentId) => isAdmin(user) || (Boolean(departmentId) && user?.headOf === departmentId);
// Ward nurses also release a bed whose cleaning is done (Cleaning → Available).
export const canFinishCleaning = (user, departmentId) => canManageBeds(user, departmentId) || user?.role === 'nurse';

// Doctors and nurses edit teams and assignments; residents and students read them.
export const canManageCare = user => allows(user, 'manageCare');
// Doctors and residents prescribe; nurses also record what a patient takes at home. Students only read.
export const canPrescribe = user => allows(user, 'prescribe');
export const canRecordHomeMedication = user => allows(user, 'recordHomeMedication');
export const canAdminister = user => allows(user, 'administer');
