// Shared by the interface and API: working roles select a view without changing assigned rights.
import { allows, roleLabels } from './permissions.js';
import { departments } from './wards.js';

const clinicalRoles = ['doctor', 'nurse', 'resident', 'student', 'physiotherapist', 'laboratory', 'radiologist', 'pharmacist'];
export function workingRolesFor(user) {
  const roles = [...new Set((user?.baseRoles || [user?.role]).filter(role => clinicalRoles.includes(role)))];
  if (roles.some(role => ['doctor', 'resident'].includes(role)) && allows(user, 'administer') && !roles.includes('nurse')) roles.push('nurse');
  return roles;
}
export function workingRoleFor(user) {
  const roles = workingRolesFor(user);
  return roles.includes(user?.workingRole) ? user.workingRole : roles[0] ?? null;
}
const workspaces = {
  clinician: { id: 'clinician', label: 'Patient care' },
  laboratory: { id: 'laboratory', label: 'Laboratory' },
  radiology: { id: 'radiology', label: 'Radiology' },
};
const destinations = {
  consultants: { id: 'consultants', label: 'Consultants', description: 'Hospital consultant schedule', icon: 'dutyPhone' },
  teamwork: { id: 'teamwork', label: 'Teamwork', description: 'Teamwork and staff', icon: 'people' },
  patients: { id: 'patients', label: 'Patient list', description: 'Assigned, team and all patients', icon: 'people' },
  ward: { id: 'ward', label: 'Ward beds', description: 'Ward beds and patients', icon: 'bed' },
  schedule: { id: 'schedule', label: 'Appointment times', description: 'Appointment and procedure scheduling', icon: 'calendar' },
  tasks: { id: 'tasks', label: 'Care tasks', description: 'Clinical tasks', icon: 'clipboard' },
  worklist: { id: 'worklist', label: 'Worklist', icon: 'list' },
  theatre: { id: 'theatre', label: 'Operations', description: 'Operations and theatre plan', icon: 'scalpel' },
  infection: { id: 'infection', label: 'Infection control', icon: 'microbe' },
  oncology: { id: 'oncology', label: 'Oncology', description: 'Oncology care', icon: 'ribbon' },
  medicines: { id: 'medicines', label: 'Medicine management', icon: 'pill' },
};

// A person with several roles (user.baseRoles, resolved by the server) gets the workspaces of each; the first role's come first.
export function workspacesFor(user) {
  if (user?.supportRole) return [{ id: 'support', label: roleLabels[user.supportRole] }];
  const roles = workingRolesFor(user), selected = workingRoleFor(user);
  const ids = [selected, ...roles.filter(role => role !== selected)].flatMap(role => role === 'laboratory' ? ['laboratory'] : role === 'radiologist' ? ['radiology', 'clinician']
    : ['doctor', 'nurse', 'resident', 'student', 'physiotherapist', 'pharmacist'].includes(role) ? ['clinician'] : []);
  return [...new Set(ids)].map(id => workspaces[id]);
}

export const canUseWorkspace = (user, id) => workspacesFor(user).some(workspace => workspace.id === id);

// Role-based destinations (SIM12): each role sees the work areas it works in. Specialist areas follow the person's specialty,
// unit or department headship; administrators see every area they configure. Chart links into an area still work.
const specialtyOf = (user, ...names) => names.includes(user?.specialty);
const departmentOf = user => departments.find(department => department.wards.some(ward => ward.id === user?.wardId))?.id;
const shownTo = {
  // Outpatient clinics: doctors with clinics (not the emergency department) and clinic nurses (a nurse with a specialty).
  schedule: (user, role) => role === 'doctor' ? user.wardId !== 'ed' : role === 'nurse' && Boolean(user.specialty),
  theatre: user => specialtyOf(user, 'Anaesthesiology', 'General surgery') || [user.headOf, departmentOf(user)].some(id => ['surgery', 'intensive-care'].includes(id)),
  infection: user => specialtyOf(user, 'Infectious diseases', 'Infection control'),
  oncology: (user, role) => role === 'pharmacist' || specialtyOf(user, 'Oncology'),
  // Ward stock, controlled drugs and pharmacy supply: nurses and pharmacists; settings: department heads; restricted antimicrobials: ID.
  medicines: (user, role) => ['nurse', 'pharmacist'].includes(role) || Boolean(user.headOf) || specialtyOf(user, 'Infectious diseases'),
};
export const showsDestination = (user, id, role = workingRoleFor(user)) => user?.admin === true || !shownTo[id] || shownTo[id](user, role);
// Reports (evaluations, report builder, record search) are management work: department heads and administrators.
export const showsReports = user => user?.admin === true || Boolean(user?.headOf);

export function navigationFor(user, workspace = 'clinician') {
  if (!canUseWorkspace(user, workspace)) return [];
  if (workspace === 'support') return [{ id: 'support', label: roleLabels[user.supportRole], icon: 'people' }];
  const role = workingRoleFor(user);
  // Students (medical, or supervised nursing students) see patients, wards and tasks only.
  const student = role === 'student' || user.supervised === true;
  const ids = workspace === 'laboratory' ? ['worklist'] : workspace === 'radiology' ? ['worklist', 'schedule']
    : student ? ['patients', 'ward', 'tasks']
    : role === 'radiologist' ? ['patients']
    : role === 'pharmacist' ? ['medicines', 'tasks', 'patients', 'ward', 'oncology']
    : role === 'nurse' ? ['tasks', 'patients', 'ward', 'schedule', 'theatre', 'infection', 'oncology', 'medicines']
    : role === 'physiotherapist' ? ['worklist', 'patients', 'ward'] : ['patients', 'ward', 'schedule', 'tasks', 'theatre', 'infection', 'oncology', 'medicines'];
  const labels = {
    schedule: workspace === 'radiology' ? { label: 'Imaging times', description: 'Imaging schedule' } : null,
    worklist: workspace === 'laboratory' ? { label: 'Lab tests', description: 'Laboratory worklist' }
      : workspace === 'radiology' ? { label: 'Imaging worklist', description: 'Radiology worklist' }
        : role === 'physiotherapist' ? { label: 'Physiotherapy', description: 'Physiotherapy tasks' } : null,
  };
  const shown = workspace === 'clinician' ? ids.filter(id => showsDestination(user, id, role)) : ids;
  // ED staff start in their own unit through the same Ward beds destination.
  if (workspace === 'clinician' && user.wardId === 'ed' && ['doctor', 'resident', 'nurse', 'student'].includes(role))
    shown.unshift(...shown.splice(shown.indexOf('ward'), 1));
  // SIM13 4P9: physiotherapists request no consultations; Teamwork (rota, absence, notices) is for all staff.
  return [...shown, ...(workspace === 'clinician' && !student ? [...(role === 'physiotherapist' ? [] : ['consultants']), 'teamwork'] : [])].map(id => labels[id] ? { ...destinations[id], ...labels[id] } : destinations[id]);
}

export const defaultDestination = (user, workspace = workspacesFor(user)[0]?.id) => navigationFor(user, workspace)[0]?.id ?? null;

// Keep the names and role exclusions the same in chart navigation and help.
export function chartTabsFor(user, language, intensiveCare = false) {
  const role = workingRoleFor(user);
  const nursing = role === 'doctor' && language === 'et' ? 'Nursing care tab' : 'Nursing care';
  return [
    ['chart', 'Chart'], ['documentation', 'Documentation'], ['medications', 'Medications'],
    ['lab', 'Lab results'], ['imaging', 'Imaging'], ['flowsheet', 'Flowsheet'],
    ...(intensiveCare ? [['icu', 'Intensive care monitoring']] : []),
    ['nursing-care', nursing], ['specialties', 'Specialty records'], ['exchange', 'Data exchange'],
  ].filter(([id]) => !(role === 'radiologist' && ['nursing-care', 'exchange'].includes(id)));
}

export const signInAreas = user => navigationFor(user, workspacesFor(user)[0]?.id);
export function signInDestination(user) {
  const areas = signInAreas(user);
  return areas.find(area => area.id === user?.preferences?.startArea)?.id ?? areas[0]?.id ?? null;
}

// Resolve this hospital's saved shortcuts and new openings against the current workspace.
export function recentChartIds(previous, openedId, recordsById) {
  const ids = openedId ? [openedId, ...previous.filter(id => id !== openedId)] : previous;
  return ids.filter(id => {
    const record = recordsById.get(id);
    return record && !record.restricted;
  }).slice(0, 100);
}
