// Function rights (r1-security), shared by the browser and the API.
// Each right lists the built-in roles that hold it by default, so the seeded roles behave as the earlier fixed rules did.
// Administrators assign roles to people and rights to roles; the server sends each person's resolved rights as user.permissions.
const clinical = ['doctor', 'nurse', 'resident', 'student', 'physiotherapist', 'laboratory', 'radiologist', 'pharmacist'];
export const supportRoles = ['registrar', 'ward-assistant', 'billing'];
const billers = ['doctor', 'resident', 'nurse', 'billing'];
export const permissionDefinitions = {
  viewBilling: { label: 'View billing records', roles: billers },
  issueInvoice: { label: 'Issue invoices and estimates', roles: billers },
  checkDebt: { label: 'Check patient debt', roles: billers },
  codeServices: { label: 'Correct and void service codes', roles: ['billing'] },
  retryInvoice: { label: 'Retry rejected invoices', roles: ['billing'] },
  creditInvoice: { label: 'Credit and replace issued invoices', roles: [] },
  recordService: { label: 'Record performed services', roles: ['doctor', 'resident', 'nurse', 'physiotherapist'] },
  editPatient: { label: 'Edit patient details', roles: ['doctor', 'resident', 'nurse', 'registrar'] },
  enterExternalResult: { label: 'Enter external result', roles: ['laboratory'] },
  orderLab: { label: 'Order laboratory tests', roles: ['doctor', 'resident', 'student', 'nurse', 'laboratory', 'radiologist'] },
  recordVitals: { label: 'Record observations', roles: ['doctor', 'resident', 'nurse', 'physiotherapist'] },
  grantAccess: { label: 'Grant temporary chart access', roles: ['doctor', 'resident'] },
  searchRecords: { label: 'Search patient records', roles: ['doctor', 'resident', 'nurse'] },
  exchangeData: { label: 'Exchange patient data', roles: ['doctor', 'resident', 'nurse'] },
  prescribe: { label: 'Prescribe medicines and order imaging', roles: ['doctor', 'resident'] },
  administer: { label: 'Record given medicines', roles: ['doctor', 'resident', 'nurse'] },
  recordHomeMedication: { label: 'Record home medication', roles: ['doctor', 'resident', 'nurse', 'pharmacist'] },
  diagnose: { label: 'Record diagnoses', roles: ['doctor', 'resident'] },
  writeSummary: { label: 'Write discharge summaries', roles: ['doctor', 'resident'] },
  bookTransport: { label: 'Book patient transport', roles: ['doctor', 'resident', 'nurse', 'ward-assistant'] },
  register: { label: 'Register patients', roles: ['doctor', 'resident', 'nurse', 'registrar'] },
  admit: { label: 'Admit, discharge and request operations', roles: ['doctor', 'resident'] },
  refer: { label: 'Send referrals', roles: ['doctor', 'resident'] },
  book: { label: 'Book appointments', roles: ['doctor', 'resident', 'nurse', 'registrar', 'ward-assistant'] },
  manageCare: { label: 'Change care teams', roles: ['doctor', 'nurse'] },
  documentTheatre: { label: 'Document in operating rooms and intensive care', roles: ['doctor', 'resident', 'nurse'] },
  breakGlass: { label: 'Open other charts with a reason', roles: clinical },
  readLogs: { label: 'Read audit and security logs', roles: [] },
};

// True when the person holds the right. Without resolved rights (static fixtures) the built-in role defaults apply.
export const allows = (user, permission) => Array.isArray(user?.permissions) ? user.permissions.includes(permission) : permissionDefinitions[permission].roles.includes(user?.role);

// Seeded roles. Clinical roles keep their rights; IT administrators and auditors have no clinical work area and read no charts.
// A role "based on" a clinical role gets that role's work areas and the rules still written for it; its rights come from its list.
export const roleLabels = { registrar: 'Registration clerk', 'ward-assistant': 'Ward assistant', billing: 'Billing clerk', pharmacist: 'Pharmacist', doctor: 'Doctor', nurse: 'Nurse', resident: 'Resident', student: 'Student', physiotherapist: 'Physiotherapist', 'nursing-student': 'Nursing student', midwife: 'Midwife', laboratory: 'Laboratory staff', radiologist: 'Radiologist', itadmin: 'IT administrator', auditor: 'Auditor' };
export const builtInRoles = [
  ...[...clinical, ...supportRoles].map(id => ({ id, label: roleLabels[id], basedOn: id, permissions: Object.keys(permissionDefinitions).filter(key => permissionDefinitions[key].roles.includes(id)), adGroup: '', idleMinutes: null, builtIn: true })),
  // 3S1: a nursing student works as a nurse under supervision: no medicine rights, and notes wait for a mentor nurse's countersignature.
  { id: 'nursing-student', label: roleLabels['nursing-student'], basedOn: 'nurse', permissions: ['breakGlass'], supervised: true, adGroup: '', idleMinutes: null, builtIn: true },
  // SIM14: a midwife works as a nurse (observations, medicines given, nursing care) and keeps the obstetric records; no prescribing.
  { id: 'midwife', label: roleLabels.midwife, basedOn: 'nurse', permissions: Object.keys(permissionDefinitions).filter(key => permissionDefinitions[key].roles.includes('nurse')), adGroup: '', idleMinutes: null, builtIn: true },
  { id: 'itadmin', label: roleLabels.itadmin, basedOn: null, permissions: ['readLogs'], adGroup: '', idleMinutes: 15, builtIn: true },
  { id: 'auditor', label: roleLabels.auditor, basedOn: null, permissions: ['readLogs'], adGroup: '', idleMinutes: null, builtIn: true },
];
export const clinicalRoles = clinical;

export const accessLevels = ['none', 'read', 'write'];
export const patientFieldDefinitions = {
  personalCode: 'Personal code',
  'contact.address': 'Address',
  'contact.phone': 'Phone',
  'contact.email': 'Email',
  'contact.nextOfKin': 'Next of kin',
  bloodType: 'Blood type',
  weightKg: 'Weight',
  allergies: 'Allergies',
  conditions: 'Conditions',
};
// Keep this independent of documents.js, whose clinical helpers import permissions through care-teams.js.
export const documentAccessDefinitions = {
  clinical: 'Medical daily note',
  nursing: 'Nursing note',
  physiotherapy: 'Physiotherapy note',
  consultation: 'Consultation note',
  'medical-history': 'Medical history',
  'nursing-history': 'Nursing history',
  'care-plan': 'Nursing care plan',
  admission: 'Admission note',
  outpatient: 'Outpatient visit note',
  emergency: 'Emergency visit note',
  'day-care': 'Day care note',
  procedure: 'Procedure note',
  'patient-instructions': 'Patient instructions',
  'medication-review': 'Medication review note',
};

export const fieldAccessLevel = (user, key) => user?.fieldAccess?.[key === 'allergyDetails' ? 'allergies' : key] ?? 'write';
export const documentAccessLevel = (user, kind) => user?.documentAccess?.[Object.hasOwn(documentAccessDefinitions, kind) ? kind : 'clinical'] ?? 'write';

// A person's roles, extra rights and removed rights become their base roles and rights.
export function resolveAccess(roleIds, definitions, grants = [], revokes = []) {
  const roles = roleIds.map(id => definitions.find(role => role.id === id)).filter(Boolean);
  const baseRoles = [...new Set(roles.map(role => role.basedOn).filter(id => clinicalRoles.includes(id)))];
  const permissions = [...new Set([...roles.flatMap(role => role.permissions), ...grants])].filter(key => !revokes.includes(key));
  // A nonclinical work area never counts as a clinical base, including in care-team assignment.
  const supportRole = !baseRoles.length && (roles.find(role => supportRoles.includes(role.basedOn))?.basedOn ||
    (permissions.includes('register') ? 'registrar' : permissions.includes('viewBilling') ? 'billing' :
      permissions.includes('bookTransport') ? 'ward-assistant' : null));
  const clinical = roles.filter(role => clinicalRoles.includes(role.basedOn));
  const studyIds = clinical.some(role => role.studyIds == null) ? null : [...new Set(clinical.flatMap(role => role.studyIds || []))];
  const policy = (name, definitions) => Object.fromEntries(Object.keys(definitions).map(key => [key,
    accessLevels[Math.max(0, ...clinical.map(role => accessLevels.indexOf(role[name]?.[key] ?? 'write')))],
  ]));
  if (supportRole) {
    const fieldAccess = Object.fromEntries(Object.keys(patientFieldDefinitions).map(key => {
      const limit = key === 'personalCode' ? 'read' : supportRole === 'registrar' &&
        ['contact.address', 'contact.phone', 'contact.email'].includes(key) ? 'write' : 'none';
      const levels = roles.filter(role => role.basedOn === supportRole || !role.basedOn).map(role => accessLevels.indexOf(role.fieldAccess?.[key] ?? limit));
      return [key, accessLevels[Math.min(accessLevels.indexOf(limit), Math.max(0, ...levels))]];
    }));
    return { role: supportRole, supportRole, baseRoles: [], permissions, studyIds: roles.some(role => role.studyIds != null) ? [] : null, fieldAccess,
      documentAccess: policy('documentAccess', documentAccessDefinitions), roleIdle: roles.find(role => role.idleMinutes)?.idleMinutes ?? null };
  }
  return { role: baseRoles[0] ?? null, baseRoles, permissions, studyIds, ...(clinical.length > 0 && clinical.every(role => role.supervised === true) ? { supervised: true } : {}),
    fieldAccess: policy('fieldAccess', patientFieldDefinitions), documentAccess: policy('documentAccess', documentAccessDefinitions),
    roleIdle: roles.find(role => role.idleMinutes)?.idleMinutes ?? null };
}
