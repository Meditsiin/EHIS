import test from 'node:test';
import assert from 'node:assert/strict';
import { allergyBadge, installPatientCase, headerStrip, caseDetailRows, caseDetailEditor, readCaseDetail, observationSchedule } from '../ehr/patient-case-view.js';
import { installInfectionOncology, infectionBadge } from '../ehr/infection-oncology-view.js';
import { caseDetailValue } from '../ehr/patient-case.js';
import { setLanguage } from '../ehr/i18n.js';
import { fieldAccessLevel } from '../ehr/permissions.js';
import { menuGroup, menuItem } from '../ehr/views.js';
import { caseNoticesBlock, installDischarge, summaryActions } from '../ehr/discharge.js';

const leo = {
  patient: { id: 'DEMO-2051', name: 'Leo Anders', observationTimes: [{ time: '06:00' }, { time: '14:00' }, { time: '22:00' }] },
  specialties: [{ id: 'SPC-LEO-STUDY', kind: 'studyEnrolment', status: 'Enrolled', values: { studyId: 'HEART-EE', consentDate: '2026-11-20' } }],
};

function mounted(record = leo, currentUser = { role: 'doctor' }, infectionOncology) {
  const originalDocument = globalThis.document, originalInterval = globalThis.setInterval;
  const events = {}, saved = [], dialogs = [];
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  globalThis.setInterval = () => null;
  try {
    const context = {
      state: { role: 'clinician', currentUser, infectionOncology },
      root: { addEventListener() {} },
      dialog: { addEventListener: (name, handler) => { (events[name] ||= []).push(handler); } },
      records: () => [record], record: () => record,
      stamp: value => value, date: value => value.slice(0, 10),
      icon: () => '',
      patientIdentity: patient => patient.name,
      openDialog: (...args) => dialogs.push(args),
      saveChange: (...args) => saved.push(args),
    };
    installPatientCase(context);
    if (infectionOncology) installInfectionOncology(context);
  } finally {
    globalThis.document = originalDocument;
    globalThis.setInterval = originalInterval;
  }
  return { events, saved, dialogs };
}
const row = (label, value, key) => `<dt>${label}</dt><dd${key ? ` data-edit="${key}"` : ''}>${value}</dd>`;
const timeForm = times => ({ querySelectorAll: () => times.map(value => ({ querySelector: () => ({ value, matches: () => false }), hasAttribute: () => false })) });

test('the allergy chip names the substances, severe ones first, and counts the rest', () => {
  const badge = (allergyDetails, most = 2) => allergyBadge({ allergyDetails }, most);
  const rash = { allergen: 'Penicillin', reaction: 'Rash', severity: 'Mild', certainty: 'Confirmed' }, severe = { allergen: 'Latex', reaction: 'Anaphylaxis', certainty: 'Confirmed' };
  assert.equal(badge([rash]), 'Allergy: Penicillin (rash)');
  assert.equal(badge([rash], 1), 'Allergy: Penicillin', 'a narrow header keeps the name');
  assert.equal(badge([rash, { ...rash, allergen: 'Ibuprofen' }, severe]), '⚠ Allergies: Latex, Penicillin +1 · Severe (1)');
  assert.equal(allergyBadge({ allergies: ['Penicillin · rash'] }, 2), 'Allergy: Penicillin (rash)', 'a free-text entry reads the same');
});

test('the header tells "no known allergies" from "nobody asked"', () => {
  const header = allergies => { const record = { patient: { id: leo.patient.id, allergies }, encounters: [], diagnoses: [] }; mounted(record); return headerStrip(record).secondary; };
  assert.match(header(['No known drug allergies']), /class="pc-chip " data-action="manage-allergies">No known allergies</);
  assert.match(header([]), /class="pc-chip amber" data-action="manage-allergies">Allergies not recorded</);
  assert.doesNotMatch(header(['Penicillin · rash']), /No known allergies|Allergies not recorded/);
});

test('chart menu rows escape their text and a heading without rows is left out', () => {
  assert.equal(menuItem('Interim summary', 'data-x', { state: '<b>' }), '<button type="button" data-x><span>Interim summary</span><small>&lt;b&gt;</small></button>');
  assert.equal(menuGroup('Visit', ''), '');
});

test('the chart row opens the stay’s summaries directly and offers a missing one only to its writers', () => {
  const target = { addEventListener() {} }, { addEventListener: listener, document: page } = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  try {
    const state = { role: 'clinician', encounterId: 'old', currentUser: { id: 'demo-andres', role: 'doctor' } };
    const record = { encounters: [{ id: 'old', type: 'Inpatient', status: 'Completed', dischargedBy: 'Doctor' }, { id: 'now', type: 'Inpatient', status: 'Active' }, { id: 'imported', type: 'Inpatient', status: 'Completed' }], dischargeDocuments: [], events: [], notes: [{ id: 'N1', title: 'September discharge summary' }] };
    installDischarge({ root: target, dialog: target, state, record: () => record, records: () => [record], date: value => value.slice(0, 10), icon: () => '', careContext: () => ({ teams: [], assignments: [] }) });
    const actions = id => { state.encounterId = id; return summaryActions((menu, label, items) => `MENU ${label} ${items}`); };
    assert.match(actions('old'), /data-epi-new="epicrisis"/);
    assert.equal(actions('imported'), '', 'Imported history is not an unfinished backlog');
    state.currentUser = { id: 'demo-jaana', role: 'nurse' };
    assert.equal(actions('old'), '');
    const doc = (id, kind, encounterId, signedAt, status = 'Signed') => ({ id, kind, encounterId, status, signedAt, createdAt: signedAt });
    record.dischargeDocuments = [doc('E1', 'epicrisis', 'old', '2026-11-01T10:00:00Z'), doc('I1', 'interim', 'now', '2026-12-01T10:00:00Z')];
    assert.match(actions('old'), /^<button[^>]*data-epi-open="E1">Discharge summary<\/button>$/);
    assert.match(actions('now'), /data-epi-open="I1">Interim summary · 2026-12-01</);
    record.dischargeDocuments.push(doc('I2', 'interim', 'now', '2026-12-03T10:00:00Z', 'Draft'));
    record.events = [{ id: 'V1', encounterId: 'imported', noteId: 'N1', label: 'Discharge summary', time: '2026-09-14T08:00:00Z' }];
    assert.match(actions('imported'), /^<button[^>]*data-note="N1">Discharge summary</, 'An imported summary stored as a note opens the same way');
    assert.match(actions('now'), /^MENU Summaries .*data-epi-open="I2".*data-epi-open="I1"/, 'Newest first');
  } finally { globalThis.addEventListener = listener; globalThis.document = page; }
});

test('the Tasks page renders case notifications for a doctor', () => {
  const target = { addEventListener() {} }, { addEventListener: listener, document: page } = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  try {
    installDischarge({ root: target, dialog: target, state: { currentUser: { id: 'demo-andres', role: 'doctor' } }, records: () => [], careContext: () => ({ teams: [], assignments: [] }) });
    assert.match(caseNoticesBlock(), /Case notifications[\s\S]*No case notifications/);
  } finally { globalThis.addEventListener = listener; globalThis.document = page; }
});

test('header keeps each register precaution on its organism and labels only additional isolation types', () => {
  const record = { patient: { id: leo.patient.id }, encounters: [], diagnoses: [{ code: 'N17.9', status: 'Active' }] };
  const entry = { type: 'infection', patientId: record.patient.id, kind: 'Carrier', from: '2026-01-01T00:00:00Z' };
  const rows = [{ ...entry, agentId: 'mrsa', isolation: 'Contact' }, { ...entry, agentId: 'tb', isolation: 'Airborne' }];
  mounted(record, undefined, { rows, cultures: [] });
  const header = () => headerStrip(record, infectionBadge(record.patient.id)).secondary;
  assert.match(header(), /MRSA \(Carrier · Contact isolation\).*Pulmonary tuberculosis \(Carrier · Airborne isolation\)/);
  assert.match(header(), />MRSA, TB<\/button>/);
  assert.doesNotMatch(header(), /☣|✚|pc-alert-isolation|pc-alert-critical/);

  record.patient.isolation = [{ category: 'Contact', reason: 'MRSA' }];
  assert.doesNotMatch(header(), /pc-alert-isolation/);
  record.patient.isolation.push({ category: 'Protective', reason: 'First reason' }, { category: 'Protective', reason: 'Second reason' });
  assert.match(header(), />Protective isolation<\/span>.*First reason.*Second reason/);
  rows[0].to = '2026-01-02T00:00:00Z';
  assert.match(header(), />Contact isolation · Protective isolation<\/span>/);
  rows[1].isolation = 'None';
  record.patient.isolation = [{ category: 'Airborne', reason: 'Independent' }];
  assert.match(header(), />Airborne isolation<\/span>/);
  try {
    setLanguage('et');
    assert.match(header(), />Õhkisolatsioon<\/span>/);
    rows.length = 0;
    record.patient.isolation = [{ category: 'Contact and droplet', reason: 'Independent' }];
    assert.match(header(), />Kontakt- ja piiskisolatsioon<\/span>/);
    assert.doesNotMatch(header(), /io-badge|☣/);
  } finally { setLanguage('en'); }
});

test('patient details show authoritative study enrolments with status, consent date and an actionable record link', () => {
  mounted();
  const html = caseDetailRows(leo.patient, row).join('');
  assert.match(html, /data-spc-record="SPC-LEO-STUDY"/);
  assert.match(html, /HEART-EE: SGLT2 inhibitor/);
  assert.match(html, /Enrolled · Consent date: 2026-11-20/);
  assert.match(html, /data-spc-hub="research"/);
  assert.doesNotMatch(html, /data-edit="studies"/);
  assert.doesNotMatch(html, /Planned observation times|06:00|14:00|22:00/);

  const updated = structuredClone(leo);
  updated.specialties[0].status = 'Withdrawn';
  updated.patient.studies = [{ study: '<external study>', since: '2025-01-01' }];
  mounted(updated);
  const changed = caseDetailRows(updated.patient, row).join('');
  assert.match(changed, /Withdrawn · Consent date/);
  assert.match(changed, /Other recorded studies/);
  assert.match(changed, /&lt;external study&gt;/);
  assert.match(changed, /data-edit="studies"/);

  mounted({ patient: { id: 'empty' }, specialties: [] });
  assert.match(caseDetailRows({ id: 'empty' }, row).join(''), /No clinical study enrolments/);
});

test('read-only study summary retains its patient-field policy key', () => {
  const user = { role: 'doctor', fieldAccess: { studies: 'none' } };
  mounted(leo, user);
  const policyRow = (label, value, key, policyKey = key) => row(label, fieldAccessLevel(user, policyKey) === 'none' ? 'Restricted' : value, key);
  const hidden = caseDetailRows(leo.patient, policyRow).join('');
  assert.match(hidden, /Clinical studies<\/dt><dd>Restricted/);
  assert.doesNotMatch(hidden, /HEART-EE|SPC-LEO-STUDY|data-spc-hub="research"/);
});

test('observation schedule belongs to clinical monitoring, shows the current frequency and honors read-only display', () => {
  const record = { ...leo, observationPlans: [{ at: '2026-12-01T10:00:00Z', frequency: 'Hourly' }] };
  mounted(record);
  const html = observationSchedule(record, { editable: true });
  assert.match(html, /Observation schedule/);
  assert.match(html, /Hourly/);
  assert.match(html, /06:00 · 14:00 · 22:00/);
  assert.match(html, /data-pc-observation-times="DEMO-2051"/);
  assert.doesNotMatch(observationSchedule(record), /data-pc-observation-times/);
  assert.equal(observationSchedule({ ...record, restricted: true }), '');
  assert.doesNotMatch(observationSchedule(record, { editable: true, user: { role: 'doctor', fieldAccess: { observationTimes: 'read' } } }), /data-pc-observation-times/);
  assert.equal(observationSchedule(record, { editable: true, user: { role: 'doctor', fieldAccess: { observationTimes: 'none' } } }), '');
  mounted(record);
  setLanguage('et');
  try { assert.match(observationSchedule(record), /Eluliste näitajate mõõtmisajad/); }
  finally { setLanguage('en'); }
});

test('routine-time editor retains selected rows and submits the edited patient schedule', () => {
  const ui = mounted();
  const html = caseDetailEditor('observationTimes', leo.patient);
  assert.match(html, /type="time" step="900"/);
  const value = readCaseDetail('observationTimes', timeForm(['06:00', '14:00', '', '22:00']));
  assert.deepEqual(value, leo.patient.observationTimes, 'Time-only rows must not be discarded as empty selects');
  assert.deepEqual(caseDetailValue('observationTimes', value), value);
  assert.deepEqual(caseDetailValue('observationTimes', [{ time: '22:00' }, { time: '06:00' }]), [{ time: '06:00' }, { time: '22:00' }], 'Saved schedules follow the clock after times are added or changed');
  assert.throws(() => caseDetailValue('observationTimes', [{ time: '14:07' }]), /listed time/);
  const form = Object.assign(timeForm(['08:00', '20:00']), { id: 'pc-observation-times-form', dataset: { patient: leo.patient.id } });
  for (const submit of ui.events.submit) submit({ target: form, preventDefault() {} });
  assert.deepEqual(ui.saved[0].slice(0, 2), ['patients/DEMO-2051/details/observationTimes', { value: [{ time: '08:00' }, { time: '20:00' }] }]);
  assert.equal(ui.saved[0][3].method, 'PUT');
});
