// The server and browser independently derive the same small set of UI proposals.
// No API paths, selectors or executable instructions come from the model.
import { configuredTests, orderGroups, catalogueTest, panelForAnalyte, formulary, tallinnTimeToISO } from './model.js';
import { transportModes } from './discharge.js';
import { authoredDocumentKinds, documentationTypes } from './documents.js';
import { allows, documentAccessLevel, canAssignPatientTask } from './permissions.js';
import { enabledScores } from './scores.js';
import { specialtyGroups } from './specialties.js';
import { administrationGroupsFor, canUseWorkspace, chartTabsFor, navigationFor, workingRoleFor } from './navigation.js';
import { canOrderServices, imagingAvailableAt } from './orders.js';
import { canOrderImaging, imagingRegions, imagingPriorities } from './radiology.js';
import { canRefer, refersAllied, alliedReferralIds, referralSpecialties, referralPriorities } from './referrals.js';
import { canManageCare, isAdmin } from './care-teams.js';
import { recordText } from './i18n.js';
import { canAdmit, canRegister } from './adt.js';

export function writableTypes(user) {
  const kinds = authoredDocumentKinds(workingRoleFor(user), user?.roles);
  return documentationTypes.filter(type => kinds.includes(type.id) && documentAccessLevel(user, type.id) === 'write');
}

const choice = options => ({ type: 'enum', options });
const freeText = { type: 'text' };
// Instructions may include one optional shortcut. Derive these from rights only:
// even the presence of a duplicate flag must not leak into a how-to prompt.
function destinations(user, workspace, attached, language, scores) {
  const targets = navigationFor(user, workspace).map(item => ['page:' + item.id, item.label]);
  if (isAdmin(user)) {
    for (const views of administrationGroupsFor(user)) for (const [id, label] of views) {
      if (['staff', 'roles', 'settings', 'duplicates', 'catalogues', 'organisation', 'fields', 'safety'].includes(id)) targets.push(['admin:' + id, ['Administration', ...new Set([views[0][1], label])].join(' → ')]);
    }
  }
  if (workspace !== 'clinician') return targets;
  if (targets.some(([id]) => id === 'page:patients')) {
    targets.push(['search', 'Open patient']);
    if (canManageCare(user)) targets.push(['care-teams', 'Patient list → Care teams'], ['new-team', 'New team']);
  }
  if (canRegister(user)) targets.push(['register', 'Register patient']);
  if (!attached) return targets;
  if (canManageCare(user)) targets.push(['care-assignment', 'Change care team']);
  if (allows(user, 'grantAccess')) targets.push(['temporary-access', 'Temporary access']);
  for (const [id, title] of chartTabsFor(user, language, true)) {
    if (id !== 'documentation' || documentationTypes.some(type => documentAccessLevel(user, type.id) !== 'none')) targets.push(['tab:' + id, title]);
  }
  targets.push(['scores', 'Scores'], ['forms', 'Forms']);
  if (scores) for (const score of enabledScores(scores)) targets.push(['score:' + score.id, score.short + ' · ' + score.label]);
  for (const [id, label] of specialtyGroups(user)) targets.push(['specialty:' + id, 'Specialty records → ' + (id === 'screening' ? 'Screening records' : label)]);
  if (canAssignPatientTask(user)) targets.push(['new-task', 'New task']);
  if (canRegister(user) || isAdmin(user)) targets.push(['duplicate', 'Review duplicate']);
  if (isAdmin(user)) targets.push(['correct', 'Correct identity']);
  if (canRegister(user)) targets.push(['identify', 'Identify patient'], ['ward-transfer', 'Transfer within hospital']);
  if (canAdmit(user)) targets.push(['admit', 'Admit patient'], ['visit', 'New outpatient visit'], ['convert', 'Change to inpatient'], ['finish', 'Finish visit']);
  if (canAdmit(user) || canRegister(user)) targets.push(['discharge', 'Discharge']);
  if (allows(user, 'recordVitals')) targets.push(['vitals', 'Record observations']);
  if (canOrderServices(user)) targets.push(['catalogue', 'New order']);
  if (allows(user, 'orderLab')) targets.push(['labs', 'New lab order']);
  if (canOrderImaging(user)) targets.push(['imaging', 'New imaging order']);
  if (canRefer(user) || refersAllied(user)) targets.push(['referral', 'New referral']);
  if (writableTypes(user).length) targets.push(['entry', 'New entry']);
  if (allows(user, 'prescribe')) targets.push(['prescription', 'New prescription']);
  if (allows(user, 'diagnose')) targets.push(['diagnosis', 'Add diagnosis']);
  if (allows(user, 'bookTransport')) targets.push(['transport', 'Patient transport']);
  return targets;
}

export function chatActions(user, { workspace = 'clinician', attached = true, workflow = false, language = 'en', orderConfig, hospitalId, scores } = {}) {
  if (!canUseWorkspace(user, workspace)) return [];
  const targets = destinations(user, workspace, attached, language, scores).map(([id, path]) =>
    [id, path.split(' → ').map(key => recordText(key, language)).join(' → ')]);
  const actions = targets.length ? [{ id: 'open', label: 'Open in EHIS',
    description: 'Open one page, patient tab or unsubmitted form. Conditional controls still require an eligible visit and record. duplicate opens marking or administrator review of an existing mark.',
    fields: { target: choice(targets) } }] : [];
  if (workflow || !attached || workspace !== 'clinician') return actions;
  const views = ['overview', 'medications', 'imaging', 'flowsheet', 'liver', 'renal', 'all', 'changes'];
  if (documentationTypes.some(type => documentAccessLevel(user, type.id) !== 'none')) views.push('documentation');
  for (const kind of ['clinical', 'nursing', 'physiotherapy', 'consultation']) {
    if (documentAccessLevel(user, kind) !== 'none') views.push(kind);
  }
  actions.push(
    { id: 'show-view', label: 'Show in chart', description: 'Switch chart tab. Clinical, nursing, physiotherapy and consultation are note filters. Liver, renal and all are lab results.', fields: {
      view: choice(views), range: choice(['24h', '7d', '30d', 'year', 'admission']),
    } },
    { id: 'compare', label: 'Compare encounters', description: 'Toggle previous encounter comparison for lab results or imaging.', fields: { enabled: { type: 'boolean' } } },
  );
  if (canRefer(user) || refersAllied(user)) {
    const targets = referralSpecialties.flatMap(({ id, label }) => canRefer(user)
      ? [['specialty:' + id, 'Ward consultation · ' + label], ['outpatient:' + id, 'Outpatient clinic · ' + label]]
      : alliedReferralIds.includes(id) ? [['specialty:' + id, label]] : []);
    actions.push({ id: 'refer', label: 'Review referral', fields: {
      'referral-target': choice(targets), 'referral-priority': choice(referralPriorities), 'referral-question': freeText,
    } });
  }
  if (canOrderImaging(user) && orderConfig?.imaging) {
    const studies = orderConfig.imaging.filter(item => !item.code && imagingAvailableAt(orderConfig, item, hospitalId)).slice(0, 40);
    if (studies.length) actions.push({ id: 'order-imaging', label: 'Review imaging order', fields: {
      study: choice(studies.map(item => [item.id, item.label])), 'img-region': choice(imagingRegions.map(item => [item.id, item.label])),
      'img-priority': choice(imagingPriorities), 'img-question': freeText,
    } });
  }
  if (canAssignPatientTask(user)) {
    actions.push({ id: 'task', label: 'Review task', fields: {
      'pc-task-label': { type: 'text', max: 120 }, 'pc-task-body': freeText, 'pc-task-time': { type: 'datetime' }, 'pc-task-priority': choice(['High', 'Normal', 'Low']),
    } });
  }
  if (allows(user, 'orderLab')) actions.push({ id: 'order-lab', label: 'Review lab order', fields: {
    testIds: { type: 'multi', options: [...orderGroups.map(panel => ['panel:' + panel.id, panel.shortLabel + ' · ' + panel.label]), ...Object.entries(configuredTests).filter(([id]) => catalogueTest(id) && !panelForAnalyte(id)).map(([id, test]) => [id, test.label])] },
    timing: choice(['now', 'tomorrow']), priority: choice(['routine', 'urgent']),
  } });
  if (allows(user, 'prescribe')) actions.push({ id: 'prescribe', label: 'Review prescription', fields: {
    drugId: choice(formulary.map(item => [item.id, item.name])), indication: freeText,
  } });
  const kinds = writableTypes(user);
  if (kinds.length) actions.push({ id: 'new-note', label: 'Review entry draft', fields: {
    kind: choice(kinds.map(item => [item.id, item.label])), 'note-body': { type: 'text', description: 'Only text the clinician explicitly asked to document.' },
  } });
  if (allows(user, 'diagnose')) actions.push({ id: 'add-diagnosis', label: 'Review diagnosis', fields: { code: { type: 'text', description: 'ICD-10 code' } } });
  if (allows(user, 'bookTransport')) actions.push({ id: 'book-transport', label: 'Review transport', fields: {
    'transport-mode': choice(transportModes), 'transport-time': { type: 'datetime' }, 'transport-from': freeText, 'transport-to': freeText, 'transport-note': freeText,
    'transport-oxygen': { type: 'boolean' }, 'transport-isolation': { type: 'boolean' }, 'transport-attendant': { type: 'boolean' },
  } });
  return actions;
}

export function chatProposal(actions, result) {
  const action = actions.find(item => item.id === result?.action);
  if (!action || !Array.isArray(result.values)) return null;
  const values = [];
  for (const pair of result.values) {
    const { field, value } = pair || {};
    if (typeof field !== 'string' || typeof value !== 'string' || !Object.hasOwn(action.fields, field)) continue;
    const { type, options, max } = action.fields[field];
    if (type === 'text' && (!value.trim() || value.includes('\0') || value.length > (max ?? (field === 'note-body' ? 4000 : 300)))) continue;
    if (type === 'boolean' && !['true', 'false'].includes(value)) continue;
    if (type === 'datetime') {
      try { tallinnTimeToISO(value); } catch { continue; }
    }
    if (options && !options.some(option => (Array.isArray(option) ? option[0] : option) === value)) continue;
    if (!values.some(item => item.field === field && (type !== 'multi' || item.value === value))) values.push({ field, value: value.trim() });
  }
  const required = { open: 'target', refer: 'referral-target', 'order-imaging': 'study', task: 'pc-task-label', 'show-view': 'view', compare: 'enabled', 'order-lab': 'testIds' }[action.id];
  if (action.id === 'open' && result.values.length !== 1) return null;
  if (required && !values.some(item => item.field === required)) return null;
  return { action: action.id, values };
}
