// Instructional context only. This module has no patient, database or browser handle.
// Project labels explicitly: form bodies, saved values, defaults and drafts never belong here.
import { administrationTabsFor, chartTabsFor, navigationFor, workspacesFor, canUseWorkspace, showsReports } from '../ehr/navigation.js';
import { permissionDefinitions, allows, fieldAccessLevel, patientFieldDefinitions, documentAccessLevel } from '../ehr/permissions.js';
import { documentationTypes } from '../ehr/documents.js';
import { canFillForms, formNames } from '../ehr/admin.js';
import { kinds, groups, canWrite, canAddEntry } from '../ehr/specialties.js';
import { chatActions, writableTypes } from '../ehr/chat-actions.js';
import { recordText } from '../ehr/i18n.js';
import { canOrderServices } from '../ehr/orders.js';
import { settingDefinitions } from '../ehr/settings.js';

const short = value => String(value ?? '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 100);
const fieldLimit = 24;
const groupTitles = new Map(groups);

// Only settings already used by the clinical UI. Accept a defined option or
// an in-range number, never free text, recipients, provider settings or keys.
export function workflowSettings(settings, language) {
  const result = {};
  const keys = ['changeReason', 'timelineDirection', 'fluidBalanceDayStart',
    'referralHoursRoutine', 'referralHoursSameDay', 'referralHoursUrgent', 'criticalResultMinutes',
    'labelBirthDate', 'labelAllergies', 'labelLocation'];
  for (const key of keys) {
    const definition = settingDefinitions[key], value = settings[key];
    if (value == null) continue;
    const option = definition.options?.().find(([id]) => id === value);
    const title = recordText(definition.label, language);
    if (option) result[title] = recordText(option[1], language);
    else if (Number.isInteger(value) && value >= definition.min && value <= definition.max) result[title] = value;
  }
  return result;
}

export function workspaceGuide(user, language, workspace, view) {
  const label = key => recordText(key, language);
  const clinician = canUseWorkspace(user, 'clinician');
  const pages = navigationFor(user, workspace);
  const tabs = clinician ? chartTabsFor(user, language, view === 'icu') : [];
  const [current, section] = view.split(' ');
  const adminTabs = user.admin ? administrationTabsFor(user) : [];
  const title = current === 'admin' ? adminTabs.find(([id]) => id === section)?.[1]
    : tabs.find(([id]) => id === current)?.[1] || pages.find(item => item.id === current)?.label;
  const writable = new Set(writableTypes(user).map(item => item.id));
  const newEntry = writable.size && 'New entry';
  const controls = {
    patients: ['Open patient', allows(user, 'register') && 'Register patient'],
    chart: [newEntry, canOrderServices(user) && 'New order', allows(user, 'diagnose') && 'Add diagnosis',
      allows(user, 'admit') && 'Admit', 'More'],
    documentation: [newEntry],
    medications: [allows(user, 'prescribe') && 'New prescription'],
    lab: [allows(user, 'orderLab') && 'New lab order'],
    imaging: [allows(user, 'prescribe') && 'New imaging order'],
    flowsheet: [allows(user, 'recordVitals') && 'Record observations'],
  };
  return {
    currentPage: title && label(title),
    conditionalPageActions: clinician && workspace === 'clinician' && title
      ? (controls[current] || []).filter(Boolean).map(label) : [],
    workspaces: workspacesFor(user).map(item => label(item.label)),
    sidebar: pages.map(item => label(item.label)),
    administrationTabs: adminTabs.map(([, title]) => label(title)),
    chartTabs: tabs.map(([, title]) => label(title)),
    reports: showsReports(user),
    rights: Object.fromEntries(Object.entries(permissionDefinitions).map(([id, right]) => [label(right.label), allows(user, id)])),
    fieldAccess: Object.fromEntries(Object.entries(patientFieldDefinitions).map(([id, title]) => [label(title), fieldAccessLevel(user, id)])),
    documentAccess: Object.fromEntries(documentationTypes.map(({ id, label: title }) =>
      [label(title), writable.has(id) ? 'write' : documentAccessLevel(user, id) === 'none' ? 'none' : 'read'])),
    // This describes what can be proposed on an attached chart. No draft values or executable actions.
    assistantOnChart: workspace === 'clinician' && clinician ? chatActions(user).map(item => label(item.label)) : [],
  };
}

export function formReferences(user, language, publishedFields, orderConfig) {
  if (!canUseWorkspace(user, 'clinician')) return [];
  const label = key => short(recordText(key, language));
  const path = (...keys) => keys.map(label);
  const references = [];
  const add = (name, data, aliases = []) => {
    references.push({ name: label(name), terms: [name, recordText(name, 'et'), ...aliases].join(' '), data });
  };
  for (const note of writableTypes(user)) {
    add(note.label, {
      path: path('Documentation', 'New entry', 'Document type', note.label),
      sections: note.sections?.map(label), encounterType: note.caseType && label(note.caseType),
    });
  }
  for (const [id, kind] of Object.entries(kinds)) {
    if (!canWrite(id, user) && !(kind.entries && canAddEntry(id, user))) continue;
    const group = kind.group === 'screening' ? 'Screening records' : groupTitles.get(kind.group);
    const fields = list => list?.slice(0, fieldLimit).map(field => ({ name: label(field.label), required: field.required === true }));
    add(kind.title, {
      path: path('Specialty records', group, kind.title),
      canCreateDirectly: canWrite(id, user) && !['newborn', 'telemedicine'].includes(id),
      fields: canWrite(id, user) ? fields(kind.fields) : undefined,
      entryFields: canAddEntry(id, user) ? fields(kind.entries) : undefined,
      confirm: kind.sign && label(kind.sign),
    }, [group, recordText(group, 'et')]);
  }
  if (canFillForms(user) && publishedFields) {
    const fields = publishedFields();
    for (const form of formNames({ fields })) {
      const definitions = fields.filter(field => field.form === form);
      add(form, {
        path: path('Specialty records', 'Forms', form), requiresSelectedEncounter: true,
        fields: definitions.slice(0, fieldLimit).map(field => ({
          name: label(field.label), type: label(field.type), required: field.required === 'Yes',
          condition: field.shownWhen && field.shownWhen !== 'Always' ? label(field.shownWhen) : undefined,
        })),
        save: label('Save form'),
      }, definitions.map(field => short(field.label)));
    }
  }
  if (orderConfig) {
    for (const form of orderConfig.forms || []) {
      add(form.label, { path: path('Chart', 'More', 'Forms', form.label), signer: label(form.signer) });
    }
    if (canOrderServices(user)) {
      for (const set of orderConfig.sets || []) {
        add(set.label, { path: path('Chart', 'New order', 'Order sets', set.label) });
      }
    }
  }
  return references;
}
