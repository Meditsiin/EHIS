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
  // SIM17: contact details, next of kin and other contact persons; the social worker also gets it (below).
  recordContacts: { label: 'Record contact details and contact persons', roles: ['doctor', 'resident', 'nurse', 'registrar', 'ward-assistant'] },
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
  // SIM16 decision 1: where the patient goes after discharge (e.g. a care home); the social worker also gets it (below).
  planPlacement: { label: 'Plan the discharge destination and receiving institution', roles: ['doctor', 'resident', 'nurse'] },
  admit: { label: 'Admit, discharge and request operations', roles: ['doctor', 'resident'] },
  refer: { label: 'Send referrals', roles: ['doctor', 'resident'] },
  book: { label: 'Book appointments', roles: ['doctor', 'resident', 'nurse', 'registrar', 'ward-assistant'] },
  manageCare: { label: 'Change care teams', roles: ['doctor', 'nurse'] },
  documentTheatre: { label: 'Document in operating rooms and intensive care', roles: ['doctor', 'resident', 'nurse'] },
  // SIM16: a radiographer performs examinations in the radiology workspace; writing, signing and amending reports needs this right.
  reportImaging: { label: 'Write imaging reports', roles: ['radiologist'] },
  // SIM16 decisions: no seeded role holds the lab lead right; administrators grant it to the laboratory lead. The records office
  // exports through a role an administrator gives this right.
  manageLabCatalogues: { label: 'Manage laboratory catalogues and staff workload', roles: [] },
  exportRecord: { label: 'Export a whole patient record', roles: ['doctor', 'resident'] },
  // SIM17: a bed manager (head nurse) opens and closes beds, books and cancels beds and sees capacity in her own department.
  // No seeded role holds it; department heads and administrators manage beds through their headship. Administrators grant it per person.
  manageBeds: { label: 'Manage beds, bed bookings and capacity', roles: [] },
  breakGlass: { label: 'Open other charts with a reason', roles: clinical },
  readLogs: { label: 'Read audit and security logs', roles: [] },
};

// True when the person holds the right. Without resolved rights (static fixtures) the built-in role defaults apply.
export const allows = (user, permission) => Array.isArray(user?.permissions) ? user.permissions.includes(permission) : permissionDefinitions[permission].roles.includes(user?.role);
// The records office: releases records (exportRecord) without treating; it handles the court notice of involuntary treatment.
export const releasesRecords = user => allows(user, 'exportRecord') && !['doctor', 'resident'].includes(user?.role);
// SIM16: a care assistant works as a nurse (resolved role 'nurse') but is never "the patient's nurse"; the static directory names the role.
export const isCareAssistant = user => Array.isArray(user?.permissions) ? user.careAssistant === true : user?.role === 'care-assistant';
export const isNurse = person => person?.role === 'nurse' && !isCareAssistant(person);
export const handoverDoctor = person => !person?.disabled && ['doctor', 'resident'].includes(person?.role) && allows(person, 'admit');
export const handoverNurse = person => !person?.disabled && isNurse(person) && allows(person, 'recordVitals');
// SIM17: the records office (based on physiotherapist) reads and releases; it assigns no tasks and records no scores.
export const canRecordAssessment = user => canAssignPatientTask(user) && !user?.roles?.includes('social-worker');
export const canAssignPatientTask = user => ['doctor', 'resident', 'nurse', 'physiotherapist', 'pharmacist'].includes(user?.role) && !isCareAssistant(user) && !user?.roles?.includes('records-office');
// SIM16: a radiographer works as a radiologist (resolved role) without the radiologist role; the static directory names the role.
export const isRadiographer = user => { const roles = user?.roles || [user?.role]; return roles.includes('radiographer') && !roles.includes('radiologist'); };

// Seeded roles. Clinical roles keep their rights; IT administrators and auditors have no clinical work area and read no charts.
// A role "based on" a clinical role gets that role's work areas and the rules still written for it; its rights come from its list.
export const roleLabels = { registrar: 'Registration clerk', 'ward-assistant': 'Ward assistant', billing: 'Billing clerk', pharmacist: 'Pharmacist', doctor: 'Doctor', nurse: 'Nurse', resident: 'Resident', student: 'Student', physiotherapist: 'Physiotherapist', 'nursing-student': 'Nursing student', 'care-assistant': 'Care assistant', midwife: 'Midwife', 'speech-therapist': 'Speech and language therapist', 'occupational-therapist': 'Occupational therapist', dietitian: 'Dietitian', 'social-worker': 'Social worker', psychologist: 'Clinical psychologist', 'addiction-counsellor': 'Addiction counsellor', laboratory: 'Laboratory staff', radiologist: 'Radiologist', radiographer: 'Radiographer', 'records-office': 'Records office', itadmin: 'IT administrator', auditor: 'Auditor' };
export const builtInRoles = [
  ...[...clinical, ...supportRoles].map(id => ({ id, label: roleLabels[id], basedOn: id, permissions: Object.keys(permissionDefinitions).filter(key => permissionDefinitions[key].roles.includes(id)), adGroup: '', idleMinutes: null, builtIn: true })),
  // 3S1: a nursing student works as a nurse under supervision: no medicine rights, and notes wait for a mentor nurse's countersignature.
  { id: 'nursing-student', label: roleLabels['nursing-student'], basedOn: 'nurse', permissions: ['breakGlass'], supervised: true, adGroup: '', idleMinutes: null, builtIn: true },
  // SIM16: a care assistant (hooldaja) works on the ward under the nurses: observations, basic care, fluids and a message to the nurse.
  // The API limits the routes (server/ehr-support.mjs careAssistantRoute); no medicines, notes, care plan changes, orders or billing.
  { id: 'care-assistant', label: roleLabels['care-assistant'], basedOn: 'nurse', permissions: ['recordVitals'], supervised: true, careAssistant: true, adGroup: '', idleMinutes: null, builtIn: true },
  // SIM14: a midwife works as a nurse (observations, medicines given, nursing care) and keeps the obstetric records; no prescribing.
  { id: 'midwife', label: roleLabels.midwife, basedOn: 'nurse', permissions: Object.keys(permissionDefinitions).filter(key => permissionDefinitions[key].roles.includes('nurse')), adGroup: '', idleMinutes: null, builtIn: true },
  // SIM16: allied health works as a physiotherapist (ward, worklist, therapy referrals) and writes its own discipline's note.
  // The social worker records no observations, services or scores; she plans the care-home placement (destination and receiving institution).
  // The addiction counsellor also refers on to outpatient addiction services.
  ...['speech-therapist', 'occupational-therapist', 'dietitian', 'social-worker', 'psychologist', 'addiction-counsellor'].map(id => ({ id, label: roleLabels[id], basedOn: 'physiotherapist',
    permissions: id === 'social-worker' ? ['breakGlass', 'planPlacement', 'recordContacts'] : [...Object.keys(permissionDefinitions).filter(key => permissionDefinitions[key].roles.includes('physiotherapist')), ...(id === 'addiction-counsellor' ? ['refer'] : [])], adGroup: '', idleMinutes: null, builtIn: true })),
  // SIM16: a radiographer works in radiology (worklist, schedule, examination status) but writes no reports. She reads only charts
  // with open imaging work (isRadiographer in access-log.js), so she has no break-glass reason either.
  { id: 'radiographer', label: roleLabels.radiographer, basedOn: 'radiologist', permissions: Object.keys(permissionDefinitions).filter(key => !['reportImaging', 'breakGlass'].includes(key) && permissionDefinitions[key].roles.includes('radiologist')), adGroup: '', idleMinutes: null, builtIn: true },
  // SIM17: the records office (dokumendihaldus) opens a chart with a reason, changes nothing (read-only fields and documents, below)
  // and releases or exports records.
  { id: 'records-office', label: roleLabels['records-office'], basedOn: 'physiotherapist', permissions: ['exportRecord', 'breakGlass'], adGroup: '', idleMinutes: null, builtIn: true },
  { id: 'itadmin', label: roleLabels.itadmin, basedOn: null, permissions: ['readLogs'], adGroup: '', idleMinutes: 15, builtIn: true },
  { id: 'auditor', label: roleLabels.auditor, basedOn: null, permissions: ['readLogs'], adGroup: '', idleMinutes: null, builtIn: true },
];
export const clinicalRoles = clinical;
// Changes to the seeded roles' rights. A seeded role an administrator saved before a change gains the rights the change gives it by
// default and loses those it removes for safety; what an administrator saved after the change is kept. Append one entry per change.
export const roleRightChanges = [
  { version: 1, added: ['reportImaging', 'planPlacement', 'manageLabCatalogues', 'exportRecord', 'recordContacts'], removed: { radiographer: ['breakGlass'] } },
  { version: 2, role: 'ward-assistant', added: ['recordContacts'], removed: {} },
];
export const rightsVersion = roleRightChanges.length;
// A seeded role with the administrator's saved version over it, brought up to the current rights version.
export function savedBuiltInRole(role, saved) {
  if (!saved) return { ...role, builtIn: true };
  const changes = roleRightChanges.filter(change => change.version > (saved.rightsVersion ?? 0) && (!change.role || change.role === role.id));
  const added = changes.flatMap(change => change.added).filter(key => role.permissions.includes(key));
  const removed = changes.flatMap(change => change.removed[role.id] || []);
  // A document type or field added after the role was saved takes the seeded level (e.g. psychiatric notes closed to care assistants).
  return { ...role, ...saved, permissions: [...new Set([...saved.permissions, ...added])].filter(key => !removed.includes(key)),
    fieldAccess: { ...role.fieldAccess, ...saved.fieldAccess }, documentAccess: { ...role.documentAccess, ...saved.documentAccess }, builtIn: true };
}
// SIM16: the note each therapy role writes (roles based on physiotherapist); a referral is answered with one of these or a consultation note.
export const therapyNoteKinds = { physiotherapist: 'physiotherapy', 'speech-therapist': 'speech-therapy', 'occupational-therapist': 'occupational-therapy', dietitian: 'dietetics', 'social-worker': 'social-work', psychologist: 'psychology', 'addiction-counsellor': 'addiction-counselling' };
export const referralAnswerKinds = ['consultation', ...Object.values(therapyNoteKinds)];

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
  'telephone-advice': 'Telephone advice',
  capacity: 'Capacity assessment',
  'medical-history': 'Medical history',
  'nursing-history': 'Nursing history',
  'care-plan': 'Nursing care plan',
  admission: 'Admission note',
  outpatient: 'Outpatient visit note',
  emergency: 'Emergency visit note',
  trauma: 'Trauma primary survey',
  fast: 'eFAST scan',
  'day-care': 'Day care note',
  procedure: 'Procedure note',
  'patient-instructions': 'Patient instructions',
  'medication-review': 'Medication review note',
  psychiatry: 'Psychiatric note',
  'speech-therapy': 'Speech therapy note',
  'occupational-therapy': 'Occupational therapy note',
  dietetics: 'Dietetics note',
  'social-work': 'Social work note',
  psychology: 'Psychology note',
  'addiction-counselling': 'Addiction counselling note',
};

// Mental health notes stay closed to care assistants and the records office (billing reads no notes); the sitter does not read
// social work notes either. Every clinician who may open the chart reads them.
const mentalHealthNotes = ['psychiatry', 'psychology', 'addiction-counselling'];
const closedNotes = { 'care-assistant': [...mentalHealthNotes, 'social-work'], 'records-office': mentalHealthNotes };
// SIM16: a care assistant reads the chart's documents and patient details and changes none, except the weight measured with
// the observations (declared here, after the definitions).
Object.assign(builtInRoles.find(role => role.id === 'care-assistant'), Object.fromEntries([['fieldAccess', patientFieldDefinitions], ['documentAccess', documentAccessDefinitions]]
  .map(([name, definitions]) => [name, Object.fromEntries(Object.keys(definitions).map(key => [key, key === 'weightKg' ? 'write' : closedNotes['care-assistant'].includes(key) ? 'none' : 'read']))])));
Object.assign(builtInRoles.find(role => role.id === 'records-office'), Object.fromEntries([['fieldAccess', patientFieldDefinitions], ['documentAccess', documentAccessDefinitions]]
  .map(([name, definitions]) => [name, Object.fromEntries(Object.keys(definitions).map(key => [key, closedNotes['records-office'].includes(key) ? 'none' : 'read']))])));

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
    const contactAccess = supportRole === 'registrar' || (supportRole === 'ward-assistant' && permissions.includes('recordContacts'));
    const fieldAccess = Object.fromEntries(Object.keys(patientFieldDefinitions).map(key => {
      const limit = key === 'personalCode' ? 'read' : contactAccess && key.startsWith('contact.') ? 'write' : 'none';
      const levels = roles.filter(role => role.basedOn === supportRole || !role.basedOn).map(role => accessLevels.indexOf(role.fieldAccess?.[key] ?? limit));
      return [key, accessLevels[Math.min(accessLevels.indexOf(limit), Math.max(0, ...levels))]];
    }));
    // The support editor uses the same access level for next of kin and other contact persons.
    fieldAccess.contacts = fieldAccess['contact.nextOfKin'];
    return { role: supportRole, supportRole, baseRoles: [], permissions, studyIds: roles.some(role => role.studyIds != null) ? [] : null, fieldAccess,
      documentAccess: policy('documentAccess', documentAccessDefinitions), roleIdle: roles.find(role => role.idleMinutes)?.idleMinutes ?? null };
  }
  return { role: baseRoles[0] ?? null, baseRoles, permissions, studyIds, ...(clinical.length > 0 && clinical.every(role => role.supervised === true) ? { supervised: true } : {}),
    ...(clinical.length > 0 && clinical.every(role => role.careAssistant === true) ? { careAssistant: true } : {}),
    fieldAccess: policy('fieldAccess', patientFieldDefinitions), documentAccess: policy('documentAccess', documentAccessDefinitions),
    roleIdle: roles.find(role => role.idleMinutes)?.idleMinutes ?? null };
}
