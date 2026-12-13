import test from 'node:test';
import assert from 'node:assert/strict';
import { installSpecialties, renderSpecialtyCare, specialtiesBlock } from '../ehr/specialties-view.js';
import { patientRecords } from '../ehr/model.js';
import { groups, kinds } from '../ehr/specialties.js';
import { getLanguage, setLanguage, t } from '../ehr/i18n.js';
import { h, icon } from '../ehr/views.js';

test('specialty navigation opens dedicated patient pages with matching titles and a route back', () => {
  const previousDocument = globalThis.document;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  try {
    const record = structuredClone(patientRecords[0]);
    const entry = (id, kind, status = 'Active') => ({ id, patientId: record.patient.id, kind, status, values: {}, createdAt: '2026-12-01T10:00:00Z', author: 'Doctor' });
    record.specialties = [entry('OWN-SCREENING', 'screening', 'Recorded'), entry('OWN-NUTRITION', 'homeNutrition')];
    const other = { ...patientRecords[1], specialties: [entry('OTHER-SCREENING', 'screening', 'Recorded')] };
    const handlers = {}, surface = { addEventListener(type, handler) { handlers[type] = handler; } };
    let title, body, closes = 0;
    const state = { role: 'clinician', currentUser: { role: 'doctor' } };
    installSpecialties({
      state, root: surface, dialog: surface,
      record: () => record, records: () => [record, other], patientIdentity: patient => patient.name, date: value => value,
      heading: (heading, subtitle, actions = '') => { title = heading; return `<h1>${heading}</h1>${actions}`; },
      openDialog: () => assert.fail('Specialty navigation must render a page, not open a dialog'),
      closeDialog: () => { closes++; }, render: () => { body = renderSpecialtyCare(); },
    });
    const open = group => handlers.click({ target: { closest: selector => selector.includes('[data-spc-hub]') ? { dataset: { spcHub: group } } : null } });
    const block = specialtiesBlock();
    assert.match(block, /data-spc-hub="all">Browse specialties/);
    assert.match(block, /data-spc-hub="screening">Screening records/);
    assert.doesNotMatch(block, /data-spc-hub="nutrition"/);
    open('all');
    assert.equal(state.module, 'care');
    assert.equal(state.careView, 'specialties');
    assert.equal(state.specialtyGroup, 'all');
    assert.equal(closes, 1);
    assert.equal(title, 'Specialty records');
    assert.match(body, /Maya Bennett/);
    assert.match(body, /class="specialty-choices"/);
    assert.match(body, /data-spc-hub="screening"[^]*?Records: 1/);
    assert.match(body, /Nutrition therapy plan/);
    assert.doesNotMatch(body, /data-spc-new|data-spc-kitchen|data-spc-studies|OTHER-SCREENING|OWN-SCREENING|Leo Anders/);
    open('screening');
    assert.equal(title, 'Screening records');
    assert.equal(state.specialtyGroup, 'screening');
    assert.match(body, /<h1>Screening records<\/h1>/);
    assert.match(body, /OWN-SCREENING/);
    assert.match(body, /data-spc-new="screening"/);
    assert.match(body, /data-spc-hub="all">All specialty records/);
    assert.doesNotMatch(body, /OWN-NUTRITION|OTHER-SCREENING|specialty-tabs|data-spc-kitchen|data-spc-studies|data-spc-hub="(?:nutrition|research)"/);
    open('nutrition');
    assert.equal(title, 'Nutrition');
    assert.match(body, /OWN-NUTRITION/);
    assert.match(body, /data-spc-kitchen|data-spc-home/);
    assert.match(body, /<details class="specialty-shared-tools"><summary>Shared tools/);
    assert.doesNotMatch(body, /OWN-SCREENING|data-spc-studies|data-spc-new="screening"/);
    open('research');
    assert.equal(title, 'Clinical studies');
    assert.match(body, /No records for this patient/);
    assert.match(body, /<details class="specialty-shared-tools"><summary>Shared tools/);
    assert.match(body, /data-spc-studies/);
    open('all');
    assert.equal(title, 'Specialty records');
    assert.doesNotMatch(body, /data-spc-new/);
    assert.equal(closes, 5);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('specialty add buttons show the plus icon and localized record title in every group', () => {
  const previousDocument = globalThis.document, language = getLanguage();
  globalThis.document = { documentElement: {}, head: { append() {} }, createElement: () => ({}) };
  try {
    const state = { role: 'clinician', currentUser: { role: 'doctor' } };
    const surface = { addEventListener() {} };
    const record = { ...patientRecords[0], specialties: [] };
    installSpecialties({
      state, root: surface, dialog: surface, record: () => record, records: () => [record],
      heading: () => '', patientIdentity: () => '', date: value => value,
    });
    for (const locale of ['en', 'et']) {
      setLanguage(locale);
      for (const [group] of groups) {
        state.specialtyGroup = group;
        const buttons = [...renderSpecialtyCare().matchAll(/data-spc-new="([^"]+)"([^>]*)>(.*?)<\/button>/g)];
        if (group === 'dialysis') assert.ok(buttons.some(([, kind]) => kind === 'dialysisPlan'));
        for (const [, kind, attributes, contents] of buttons) {
          const title = t(kinds[kind].title);
          assert.equal(contents, icon('plus') + h(title));
          assert.ok(attributes.includes(`aria-label="${h(t('Add record: {record}', { record: title }))}"`));
        }
      }
    }
  } finally {
    setLanguage(language);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('dialysis page opens a focused booking form with its own validation error target', () => {
  const previousDocument = globalThis.document;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  try {
    const handlers = {}, dialogHandlers = {}, root = { addEventListener(type, handler) { handlers[type] = handler; } };
    const dialog = { addEventListener(type, handler) { dialogHandlers[type] = handler; }, querySelector: selector => selector === '#spc-series-form' ? form : assert.fail('Submit must read its own form') };
    const values = { 'spc-series-template': 'DIALYSIS-A', 'spc-series-from': '2026-12-07', 'spc-series-sessions': '1' };
    const form = { id: 'spc-series-form', dataset: {}, querySelector: selector => ({ value: values[selector.slice(1)] }), querySelectorAll: () => [{ value: '1' }, { value: '5' }] };
    let saved, prevented = false, title, body, footer;
    installSpecialties({
      state: { specialtyGroup: 'dialysis', role: 'clinician', currentUser: { role: 'doctor' },
        teamwork: { absences: [{ userId: 'doctor', kind: 'absence', start: '2026-12-07T06:00:00Z', end: '2026-12-07T10:00:00Z' }] },
        outpatient: { templates: [{ id: 'DIALYSIS-A', userId: 'doctor', clinic: 'Dialysis', room: 'Station A', from: '08:00', to: '12:00', slotMinutes: 240, weekdays: [1, 3, 5] }] } }, root, dialog, stamp: value => value,
      record: () => patientRecords[0], records: () => [patientRecords[0]], patientIdentity: patient => patient.name, date: value => value,
      heading: heading => `<h1>${heading}</h1>`, openDialog: (...args) => { [title, body, footer] = args; }, saveChange: (...args) => { saved = args; },
    });
    const page = renderSpecialtyCare();
    assert.match(page, /data-spc-dialysis-series/);
    assert.doesNotMatch(page, /spc-series-form/);
    handlers.click({ target: { closest: selector => selector.includes('[data-spc-dialysis-series]') ? { dataset: {}, hasAttribute: attribute => attribute === 'data-spc-dialysis-series' } : null } });
    assert.equal(title, 'Book a dialysis series');
    assert.match(body, /spc-series-form|spc-series-error/);
    assert.match(footer, /form="spc-series-form"/);
    dialogHandlers.submit({ target: form, preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(saved[0], 'specialties/dialysis-series');
    assert.deepEqual(saved[1], { patientId: patientRecords[0].patient.id, templateId: 'DIALYSIS-A', from: '2026-12-07', sessions: 1, weekdays: [1, 5], expectedStarts: ['2026-12-11T06:00:00.000Z'] });
    assert.equal(saved[3].errorId, 'spc-series-error');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
