import test from 'node:test';
import assert from 'node:assert/strict';
import { findAllergy, medicinesBlockedBy, draftPrescription } from '../ehr/model.js';
import { decisionSupport } from '../ehr/medication-chart.js';
import { contrastAllergy } from '../ehr/radiology.js';

const patient = allergy => ({ id: 'TEST', age: 40, sex: 'Male', allergies: [allergy] });
const record = allergy => ({ patient: patient(allergy), medications: [], observations: [] });

test('prescribing matches the substance while retaining full reaction details in the warning', () => {
  const entry = 'Ibuprofen · Penicillin and N02BE01 were tolerated';
  assert.equal(findAllergy('amoxicillin', patient(entry)), null);
  assert.equal(findAllergy('paracetamol', patient(entry)), null, 'An ATC code inside reaction notes is not an allergen');
  assert.equal(findAllergy('ibuprofen', patient(entry)), entry);
  assert.deepEqual(medicinesBlockedBy(entry).map(drug => drug.id), ['ibuprofen', 'naproxen', 'aspirin']);
  for (const [allergy, drugId] of [['Penicillin · Rash', 'amoxicillin'], ['Amoksitsilliin · Lööve', 'co-amoxiclav'], ['MSPVA-d · Bronchospasm', 'ibuprofen'], ['J01C · Anaphylaxis', 'amoxicillin'], ['Paracetamol (ATC N02BE01) · Rash', 'paracetamol']]) {
    assert.equal(findAllergy(drugId, patient(allergy)), allergy, allergy);
  }
  const structured = { allergies: [], allergyDetails: [{ allergen: 'J01C', reaction: 'Anaphylaxis', severity: 'Severe', certainty: 'Confirmed', reactionDetails: 'Ibuprofen tolerated' }] };
  assert.ok(findAllergy('amoxicillin', structured));
  assert.equal(findAllergy('ibuprofen', structured), null);
});

test('cross-allergy checks ignore other drug names and ATC codes in reaction descriptions', () => {
  const cross = allergy => decisionSupport({ drugId: 'meropenem', dose: '1 g', frequency: 'Every 8 hours' }, record(allergy)).filter(alert => alert.kind === 'cross-allergy');
  assert.deepEqual(cross('Ibuprofen · Penicillin and J01C were tolerated'), []);
  for (const entry of ['Penicillin · Rash; ibuprofen tolerated', 'Amoksitsilliin · Lööve', 'J01C · Anaphylaxis']) {
    assert.equal(cross(entry)[0]?.params.allergy, entry, 'A real substance match keeps the full warning summary');
  }
  const structured = record('No known drug allergies');
  structured.patient.allergyDetails = [{ allergen: 'J01C', reaction: 'Anaphylaxis', severity: 'Severe', certainty: 'Confirmed' }];
  assert.equal(decisionSupport({ drugId: 'ceftriaxone' }, structured).find(alert => alert.kind === 'cross-allergy')?.params.allergy, 'J01C · Anaphylaxis');
});

test('non-formulary prescribing separates a drug from reaction text even without surrounding spaces', () => {
  const draft = { nonFormulary: true, name: 'Ibuprofen 200 mg', dose: '200 mg', route: 'Oral', frequency: 'Once daily' };
  assert.throws(() => draftPrescription(draft, record('Ibuprofen·Rash')), error => error.code === 'allergy');
  assert.doesNotThrow(() => draftPrescription({ ...draft, name: 'Penicillin' }, record('Ibuprofen · Penicillin was tolerated')));
});

test('contrast checks match only the recorded substance and preserve the full reaction for display', () => {
  for (const modality of ['ct', 'mr']) assert.equal(contrastAllergy(modality, patient('Ibuprofen · Iodinated contrast and gadolinium were tolerated')), null);
  const iodinated = 'Iodinated contrast · Urticaria after iohexol';
  const gadolinium = 'Gadolinium · Rash; iodinated contrast tolerated';
  assert.equal(contrastAllergy('ct', patient(iodinated)), iodinated);
  assert.equal(contrastAllergy('mr', patient(gadolinium)), gadolinium);
  assert.equal(contrastAllergy('ct', patient(gadolinium)), null);
});
