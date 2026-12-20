import test from 'node:test';
import assert from 'node:assert/strict';
import { translate, recordText, translateCommand, commandTranslations, getLanguage, setLanguage, localeTag } from '../ehr/i18n.js';
import { parseCommand, patientRecords } from '../ehr/model.js';
import { getWardBeds } from '../ehr/wards.js';
import { getStaffItems } from '../ehr/staff.js';
import { decimal, decimalText } from '../ehr/views.js';
import { parseDateInput, formatDateInput, dateInputError, inputValue } from '../ehr/date-input.js';
import { vitalSummary } from '../ehr/model.js';

test('portal choices use explicit Estonian labels instead of the count template', () => {
  assert.equal(translate('et', 'Your choices'), 'Sinu valikud');
  assert.equal(translate('et', 'Save choices'), 'Salvesta valikud');
  assert.equal(translate('et', '{count} choices', { count: 4 }), '4 valikut');
});

test('editable dates stay day-first while requests retain valid ISO calendar dates', () => {
  for (const language of ['et', 'en']) {
    const text = formatDateInput('2026-12-07', language);
    assert.equal(text, language === 'et' ? '07.12.2026' : '07/12/2026');
    assert.equal(parseDateInput(text), '2026-12-07');
  }
  assert.equal(parseDateInput('2026-12-07'), '2026-12-07', 'Programmatic ISO fills stay unambiguous');
  assert.equal(parseDateInput('29.02.2024'), '2024-02-29');
  for (const text of ['29.02.2026', '31/04/2026', '2026-02-31', '07.12/2026', '12/31/2026', '01.01.0000']) assert.equal(parseDateInput(text), null, text);
  assert.equal(parseDateInput('  '), '');
  assert.equal(dateInputError('', { min: '2026-12-01' }), '', 'Optional blanks can be cleared');
  assert.equal(dateInputError('', { required: true }), 'required');
  assert.equal(dateInputError('07.12.2026', { min: '2026-12-07', max: '2026-12-07' }), '');
  assert.equal(dateInputError('06.12.2026', { min: '2026-12-07' }), 'min');
  assert.equal(dateInputError('08/12/2026', { max: '2026-12-07' }), 'max');
  assert.equal(inputValue({ value: '07.12.2026', matches: selector => selector.includes('data-calendar-date') }), '2026-12-07');
  assert.equal(inputValue({ value: '  entered text  ', matches: () => false }), '  entered text  ', 'Non-date semantics are unchanged');
});

test('EHR translations support both languages, named values and useful fallbacks', () => {
  for (const key of ['Patient chart', 'Clinical notes', 'Nursing notes', 'Medications', 'Lab results', 'Imaging', 'Department', 'Workflow status', 'Revision history', 'Care profile', 'General care', 'Intensive care monitoring', 'Working role', 'Allocate a bed later', 'Awaiting bed allocation', 'Cancel ward transfer']) {
    assert.equal(translate('en', key), key);
    assert.notEqual(translate('et', key), key, key);
  }
  assert.equal(translate('et', 'Unregistered message'), 'Unregistered message');
  assert.equal(translate('en', 'Open {name} chart', { name: '<Maya & Leo>' }), 'Open <Maya & Leo> chart');
  assert.ok(translate('et', 'Open {name} chart', { name: '<Maya & Leo>' }).includes('<Maya & Leo>'));
  const dailyTitle = recordText('Clinical note · 04 Dec 2026', 'et');
  assert.notEqual(dailyTitle, 'Clinical note · 04 Dec 2026');
  assert.ok(dailyTitle.includes('dets'), 'Generated daily labels use Estonian dates');
});

test('record text is translated as whole phrases, with Estonian numbers and dates', () => {
  const original = getLanguage();
  try {
    setLanguage('et');
    // Array#map passes an index as the second argument; it must not switch the list back to English.
    assert.deepEqual(['Lactate', 'Blood culture'].map(recordText), ['Laktaat', 'Verekülv']);
    assert.equal(recordText('Procedure note · 19 Jan 2027'), 'Protseduuri protokoll · 19. jaan 2027');
    assert.equal(recordText('2027-02-05'), '5. veebr 2027');
    assert.equal(recordText('Majors · Temporary bed Home'), 'Raskemad haiged · Ajutine voodikoht Home');
    assert.equal(recordText('38.4 °C'), '38,4 °C');
    assert.equal(recordText('16 breaths/min'), '16 hingetõmmet/min');
    assert.equal(recordText('1,000 mL'), '1000 mL');
    assert.equal(recordText('Paracetamol 1 g'), 'Paratsetamool 1 g');
    assert.equal(recordText('Anaphylaxis (severe)'), 'Anafülaksia (raske)');
    assert.equal(recordText('Blood product order: Red cells (SAGM, leucodepleted) × 1'), 'Veretoote tellimus: Erütrotsüüdid (SAGM, leukofiltreeritud) × 1');
    // Never word by word: a phrase without its own translation stays whole.
    assert.equal(recordText('Blood pressure cuff left (tight)'), 'Blood pressure cuff left (tight)');
  } finally { setLanguage(original); }
});

test('chart access refusals have a complete translation instead of matching a generic Open template', () => {
  const message = 'Open this patient’s chart with a reason for access first.';
  const estonian = 'Ava esmalt patsiendi haiguslugu ja märgi juurdepääsu põhjus.';
  assert.equal(translate('et', message), estonian);
  assert.equal(recordText(message, 'et'), estonian);
  assert.equal(translate('en', message), message);
});

test('EHR language selection changes presentation without changing clinical enum values', () => {
  const original = getLanguage();
  const before = structuredClone(patientRecords);
  const canonicalBeds = getWardBeds('4b', patientRecords);
  const canonicalWork = getStaffItems({ role: 'laboratory', records: patientRecords });
  try {
    setLanguage('et');
    assert.equal(getLanguage(), 'et');
    assert.equal(localeTag(), 'et-EE');
    assert.notEqual(recordText('Liver panel'), 'Liver panel');
    assert.notEqual(recordText('Oral'), 'Oral');
    assert.deepEqual(getWardBeds('4b', patientRecords), canonicalBeds);
    assert.deepEqual(getStaffItems({ role: 'laboratory', records: patientRecords }), canonicalWork);
    assert.deepEqual(patientRecords, before);
    setLanguage('en');
    assert.equal(localeTag(), 'en-GB');
    assert.equal(recordText('Liver panel'), 'Liver panel');
  } finally { setLanguage(original); }
});

test('every displayed Estonian command maps to the same canonical supported action', () => {
  assert.ok(Object.keys(commandTranslations).length >= 16, 'Every command-help example has an Estonian equivalent');
  for (const [english, estonian] of Object.entries(commandTranslations)) {
    assert.equal(typeof estonian, 'string', english);
    assert.notEqual(estonian, english, english);
    const expected = parseCommand(english);
    assert.ok(!['unknown', 'clarify'].includes(expected.type), english);
    assert.deepEqual(parseCommand(translateCommand(estonian)), expected, estonian);
    assert.equal(translateCommand(english), english, 'English input keeps its original parser semantics');
  }
  for (const unsupported of ['ära telli maksapaneeli', 'telli maksapaneel ja neerupaneel', 'telli maksapaneel iga päev', 'nonsense']) {
    assert.notEqual(parseCommand(translateCommand(unsupported)).type, 'order', 'Unmatched or negated Estonian requests cannot become orders');
  }
  for (const [command, expected] of [
    ['näita viimase 7 päeva neeruanalüüse', { type: 'view', view: 'renal', range: '7d' }],
    ['näita maksaanalüüse viimase 24 tunni jooksul', { type: 'view', view: 'liver', range: '24h' }],
    ['näita analüüsitulemusi viimase 30 päeva', { type: 'view', view: 'all', range: '30d' }],
    ['palun telli neerupaneel homme hommikul kiiresti', { type: 'order', panelId: 'renal', timing: 'tomorrow', priority: 'urgent' }],
  ]) assert.deepEqual(parseCommand(translateCommand(command)), expected, command);
  for (const command of ['ära näita maksaanalüüse', 'näita maksaanalüüse ilma bilirubiinita', 'näita viimase 2 päeva neeruanalüüse']) {
    assert.ok(['unknown', 'clarify'].includes(parseCommand(translateCommand(command)).type), 'Unmatched view modifiers require clarification');
  }
});

test('numbers are typed and shown in the reader’s format but kept as plain numbers', () => {
  for (const [typed, saved] of [['38,9', 38.9], ['38.9', 38.9], [' 72 ', 72], ['-0,5', -0.5]]) assert.equal(decimal(typed), saved, typed);
  for (const typed of ['', '  ', '38,9,1', '1e3', 'abc', null]) assert.ok(Number.isNaN(decimal(typed)), 'Not silently a number: ' + typed);
  const values = { heartRate: 98, systolic: 124, diastolic: 78, respiratoryRate: 18, temperature: 38.9 };
  try {
    setLanguage('et');
    assert.equal(decimalText(38.9), '38,9');
    assert.equal(vitalSummary(values), 'Pulss 98 · RR 124/78 · HS 18 · T 38,9 °C', 'Estonian shorthand: RR is blood pressure');
  } finally { setLanguage('en'); }
  assert.equal(decimalText(38.9), '38.9');
  assert.equal(decimalText(null), '');
});

// The Estonian catalogue is one object merged from every locale file, so a key in two files shows only the last file's text.
test('each English key has one Estonian translation across the locale files', async () => {
  const { readdirSync } = await import('node:fs');
  const seen = new Map(), conflicts = [];
  for (const file of readdirSync(new URL('../ehr/', import.meta.url)).filter(name => /^locales-[\w-]+\.js$/.test(name))) {
    for (const [key, value] of Object.entries((await import(`../ehr/${file}`)).default)) {
      const earlier = seen.get(key);
      if (earlier && earlier.value !== value) conflicts.push(`${JSON.stringify(key)}: ${earlier.file}=${earlier.value} | ${file}=${value}`);
      else if (!earlier) seen.set(key, { file, value });
    }
  }
  assert.deepEqual(conflicts, []);
});

test('the listed-dose error is translated for every formulary route', async () => {
  const { formulary } = await import('../ehr/model.js');
  for (const route of new Set(formulary.flatMap(drug => drug.products.map(product => product.route)))) {
    assert.match(translate('et', `Choose a listed dose for Oxygen ${route}.`), /^Vali loendist ravimi \S+ annus \(/, route);
  }
});
