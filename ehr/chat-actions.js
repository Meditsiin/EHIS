// The server and browser independently derive the same small set of UI proposals.
// No API paths, selectors or executable instructions come from the model.
import { configuredTests, orderGroups, catalogueTest, panelForAnalyte, formulary, tallinnTimeToISO } from './model.js';
import { transportModes } from './discharge.js';
import { authoredDocumentKinds, documentationTypes } from './documents.js';
import { allows, documentAccessLevel } from './permissions.js';
import { canUseWorkspace, workingRoleFor } from './navigation.js';

export function writableTypes(user) {
  const kinds = authoredDocumentKinds(workingRoleFor(user));
  return documentationTypes.filter(type => kinds.includes(type.id) && documentAccessLevel(user, type.id) === 'write');
}

const choice = options => ({ type: 'enum', options });
const freeText = { type: 'text' };
export function chatActions(user) {
  if (!canUseWorkspace(user, 'clinician')) return [];
  const views = ['overview', 'medications', 'imaging', 'flowsheet', 'liver', 'renal', 'all', 'changes'];
  if (documentationTypes.some(type => documentAccessLevel(user, type.id) !== 'none')) views.push('documentation');
  for (const kind of ['clinical', 'nursing', 'physiotherapy', 'consultation']) {
    if (documentAccessLevel(user, kind) !== 'none') views.push(kind);
  }
  const actions = [
    { id: 'show-view', label: 'Show in chart', description: 'Switch chart tab. Clinical, nursing, physiotherapy and consultation are note filters. Liver, renal and all are lab results.', fields: {
      view: choice(views), range: choice(['24h', '7d', '30d', 'year', 'admission']),
    } },
    { id: 'compare', label: 'Compare encounters', description: 'Toggle previous encounter comparison for lab results or imaging.', fields: { enabled: { type: 'boolean' } } },
  ];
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
    const { type, options } = action.fields[field];
    if (type === 'text' && (!value.trim() || value.length > (field === 'note-body' ? 4000 : 300))) continue;
    if (type === 'boolean' && !['true', 'false'].includes(value)) continue;
    if (type === 'datetime') {
      try { tallinnTimeToISO(value); } catch { continue; }
    }
    if (options && !options.some(option => (Array.isArray(option) ? option[0] : option) === value)) continue;
    if (!values.some(item => item.field === field && (type !== 'multi' || item.value === value))) values.push({ field, value: value.trim() });
  }
  const required = { 'show-view': 'view', compare: 'enabled', 'order-lab': 'testIds' }[action.id];
  if (required && !values.some(item => item.field === required)) return null;
  return { action: action.id, values };
}
