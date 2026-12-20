import test from 'node:test';
import assert from 'node:assert/strict';
import { allergyEntries, allergySummary, caseDetailValue, defaultOverview, isSevereAllergy, patientAlerts, realAllergies } from '../ehr/patient-case.js';
import { setLanguage } from '../ehr/i18n.js';

setLanguage('en');
const row = (extra = {}) => ({ allergen: 'Penicillin', reaction: 'Unknown', severity: 'Unknown', certainty: 'Unknown', ...extra });
const bad = value => assert.throws(() => caseDetailValue('allergyDetails', value), error => error.status === 400);

test('legacy allergies separate only the substance and first reaction separator without inventing assessments', () => {
  const patient = { allergies: ['Penitsilliin · lööve · after the second dose', 'Ibuprofen', 'Diclofenac (ATC M01AB05)', 'No known drug allergies'] };
  const entries = allergyEntries(patient);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].allergen, 'Penitsilliin');
  assert.equal(entries[0].reactionDetails, 'lööve · after the second dose');
  for (const entry of entries) {
    for (const field of ['reaction', 'severity', 'certainty', 'type', 'timing']) assert.equal(entry[field], 'Unknown', field);
    assert.equal(entry.naranjo, null);
    assert.equal(entry.onset, null);
  }
  assert.equal(entries[1].reactionDetails, null);
  assert.equal(entries[2].allergen, 'Diclofenac (ATC M01AB05)');
  assert.deepEqual(realAllergies(patient), patient.allergies.slice(0, 3));
  assert.doesNotThrow(() => caseDetailValue('allergyDetails', entries));
});

test('structured entries replace matching legacy substances and recorded refutations suppress warnings', () => {
  const patient = {
    allergies: ['  PENICILLIN · old reaction', 'Contrast · old reaction', 'Latex'],
    allergyDetails: [row({ certainty: 'Refuted' }), row({ allergen: 'Contrast', reaction: 'Rash', severity: 'Severe', certainty: 'Confirmed' })],
  };
  assert.deepEqual(allergyEntries(patient).map(entry => entry.allergen), ['Latex', 'Contrast']);
  assert.equal(allergyEntries(patient, { includeRefuted: true }).find(entry => entry.allergen === 'Penicillin').certainty, 'Refuted');
  assert.deepEqual(realAllergies(patient), ['Latex', 'Contrast · Rash (severe)']);
  const alert = patientAlerts({ patient }, defaultOverview).find(item => item.kind === 'allergy');
  assert.deepEqual(alert.entries, [{ allergen: 'Latex', text: 'Latex', severe: false, user: true }, { allergen: 'Contrast', text: 'Contrast · Rash (severe) · Allergy certainty: Confirmed', severe: true, user: true }]);
});

test('reaction descriptions, categories and timing validate without imposing an assessment on legacy rows', () => {
  const entry = row({ reaction: 'Urticaria', severity: 'Moderate', type: 'Allergy', timing: 'Delayed', reactionDetails: 'Itchy raised wheals after the second dose', onset: '2024-01-03' });
  const saved = caseDetailValue('allergyDetails', [entry])[0];
  assert.equal(saved.reactionDetails, entry.reactionDetails);
  assert.equal(saved.type, 'Allergy');
  assert.equal(saved.timing, 'Delayed');
  assert.equal(saved.naranjo, null);
  assert.equal(allergySummary(saved), 'Penicillin · Urticaria (moderate) · Itchy raised wheals after the second dose · Allergy · Delayed reaction');
  const alert = patientAlerts({ patient: { allergyDetails: [saved] } }).find(item => item.kind === 'allergy');
  assert.equal(alert.entries[0].text, `${allergySummary(saved)} · Reaction date: 2024-01-03`);
  assert.equal(allergySummary(row()), 'Penicillin');
  assert.equal(allergySummary(row({ severity: 'Severe' })), 'Penicillin · Severity: Severe');
  assert.equal(allergyEntries({ allergyDetails: [row({ type: null, timing: null })] })[0].type, 'Unknown');
  for (const changes of [{ reaction: 'Invented' }, { severity: 'Critical' }, { certainty: 'Likely' }, { type: 'Delayed' }, { timing: 'Allergy' }, { reactionDetails: 'x'.repeat(301) }, { reactionDetails: { text: 'rash' } }, { unexpected: true }]) bad([row(changes)]);
});

test('header alert assessment labels translate while user-authored substance names and dates remain intact', () => {
  setLanguage('et');
  try {
    const patient = { allergyDetails: [row({ certainty: 'Confirmed', onset: '2025-03-01' })] };
    const alert = patientAlerts({ patient }).find(item => item.kind === 'allergy');
    assert.equal(alert.entries[0].text, 'Penicillin · Allergia kindlus: Kinnitatud · Reaktsiooni kuupäev: 2025-03-01');
    assert.equal(allergySummary(patient.allergyDetails[0]), 'Penicillin');
    assert.equal(allergySummary(row({ timing: 'Immediate' })), 'Penicillin · Vahetu reaktsioon');
    assert.equal(allergySummary(row({ timing: 'Delayed' })), 'Penicillin · Hiline reaktsioon');
  } finally { setLanguage('en'); }
});

test('severe header markers require an explicit severe reaction or anaphylaxis and ignore refuted or negated prose', () => {
  assert.equal(isSevereAllergy(row({ severity: 'Severe' })), true);
  assert.equal(isSevereAllergy(row({ reaction: 'Anaphylaxis', severity: 'Unknown' })), true);
  for (const reactionDetails of ['Anaphylaxis', ' ANAFÜLAKSIA ', 'Urticaria (severe)', 'Nõgestõbi (raske)']) assert.equal(isSevereAllergy(row({ reactionDetails })), true, reactionDetails);
  for (const reactionDetails of [null, 'Rash', 'No anaphylaxis', 'Anaphylaxis ruled out', 'Not severe', 'Rash (moderate)', 'Rash (severe) ruled out']) assert.equal(isSevereAllergy(row({ reactionDetails })), false, reactionDetails);
  assert.equal(isSevereAllergy(row({ reaction: 'Anaphylaxis', severity: 'Severe', certainty: 'Refuted' })), false);
  const patient = { allergies: ['Penicillin · rash', 'Morphine · Urticaria (severe)', 'Contrast · Anafülaksia'] };
  const entries = patientAlerts({ patient }).find(item => item.kind === 'allergy').entries;
  assert.deepEqual(entries.map(entry => entry.severe), [false, true, true]);
  assert.equal(entries.length, 3, 'Patient alerts keep non-severe entries for full allergy details');
});

test('Naranjo stores validated answers and reports causality without changing certainty or active allergy warnings', () => {
  const naranjo = { q1: 0, q2: 0, q3: 0, q4: 2, q5: 1, q6: 2, q7: 2, q8: 2, q9: 2, q10: 0 };
  const saved = caseDetailValue('allergyDetails', [row({ naranjo })])[0];
  assert.deepEqual(saved.naranjo, naranjo);
  assert.notEqual(saved.naranjo, naranjo);
  assert.equal(saved.certainty, 'Unknown');
  assert.match(allergySummary(saved), /Naranjo: 7 · Probable/);
  assert.equal(allergyEntries({ allergyDetails: [saved] }).length, 1);
  assert.equal(allergyEntries({ allergyDetails: [{ ...saved, certainty: 'Refuted' }] }).length, 0);
  assert.equal(caseDetailValue('allergyDetails', [row({ naranjo: null })])[0].naranjo, null);
  for (const answers of [{}, { ...naranjo, q2: 3 }, { ...naranjo, total: 99 }, { ...naranjo, q3: true }, [], false]) bad([row({ naranjo: answers })]);
});

test('a reaction date may be a year, a month or a full date, never invalid or in the future', () => {
  for (const onset of ['2019', '2019-05', '2019-05-14']) assert.equal(caseDetailValue('allergyDetails', [row({ onset })])[0].onset, onset);
  for (const onset of ['19', '2019-13', '2019-02-30', '14.05.2019', '1899', '2999']) bad([row({ onset })]);
});
