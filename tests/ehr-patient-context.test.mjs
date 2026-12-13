import test from 'node:test';
import assert from 'node:assert/strict';
import { patientContext, renderPatientContext, renderHeaderVitals } from '../ehr/patient-context.js';

const now = '2026-12-04T10:30:00+02:00';
const record = {
  patient: { id: 'patient', allergies: ['No known drug allergies'], allergyDetails: [{ allergen: 'Contrast', reaction: 'Rash', severity: 'Severe', certainty: 'Confirmed' }, { allergen: 'Refuted', certainty: 'Refuted' }], directives: { resuscitation: 'Do not attempt resuscitation', limitations: ['No intubation'], decidedAt: now, decidedBy: 'Doctor' } },
  encounters: [{ id: 'current', label: 'Current stay', status: 'Active', responsible: 'Recorded doctor' }, { id: 'previous', label: 'Previous stay', status: 'Completed' }],
  vitals: [{ id: 'prior', encounterId: 'previous', time: '2026-09-11T08:00:00+03:00', values: { heartRate: 62 } }, { id: 'current', time: '2026-12-04T08:00:00+02:00', values: { heartRate: 78, weight: 72 }, by: 'Nurse' }, { id: 'wrong', time: '2026-12-04T09:00:00+02:00', status: 'Entered in error', values: { heartRate: 120 } }, { id: 'future', time: '2026-12-05T08:00:00+02:00', values: { heartRate: 100 } }],
};
test('patient context follows encounter and measurement time without inventing historical teams', () => {
  const current = patientContext(record, { encounterId: 'current', now });
  assert.equal(current.vital.id, 'current');
  assert.deepEqual(current.clinicians, ['Recorded doctor']);
  assert.equal(current.allergies.length, 1);
  assert.equal(current.limits.dnr, true);
  const prior = patientContext(record, { encounterId: 'previous', now });
  assert.equal(prior.vital.id, 'prior');
  assert.deepEqual(prior.clinicians, []);
  assert.deepEqual(prior.nurses, []);
  assert.equal(patientContext(record, { encounterId: 'missing', now }).vital, null);
});
test('context respects withheld values, restricted charts and escapes recorded safety details', () => {
  const user = { role: 'doctor', fieldAccess: { allergies: 'none', weightKg: 'none' } };
  const context = patientContext(record, { encounterId: 'current', now, user });
  assert.deepEqual(context.allergies, []);
  assert.equal(context.vital.values.weight, undefined);
  assert.equal(record.vitals[1].values.weight, 72);
  assert.equal(renderPatientContext({ ...record, restricted: true }), '');
  const html = renderPatientContext({ ...record, patient: { ...record.patient, allergies: ['<script>unsafe</script>'] } }, { encounterId: 'current', now, stamp: value => value });
  assert.ok(html.includes('DNR') && html.includes('DNI'));
  assert.ok(html.includes('2026-12-04T08:00:00+02:00') && html.includes('Measured by'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>'));
});

test('inline header vitals show the selected measurement with time only and no author', () => {
  const html = renderHeaderVitals(record, { encounterId: 'current', now });
  assert.match(html, /HR 78/);
  assert.match(html, /<time[^>]*>08:00<\/time>/);
  assert.doesNotMatch(html, /Nurse|Measured by/);
  assert.doesNotMatch(html.replace(/<[^>]+>/g, ''), /2026/);
  assert.match(renderHeaderVitals(record, { encounterId: 'previous', now }), /HR 62/);
  assert.equal(renderHeaderVitals(record, { encounterId: 'missing', now }), '');
  assert.equal(renderHeaderVitals({ ...record, restricted: true }, { now }), '');
  const hidden = { ...record, vitals: [{ time: now, values: { weight: 72 } }] };
  assert.equal(renderHeaderVitals(hidden, { encounterId: 'current', now, user: { role: 'doctor', fieldAccess: { weightKg: 'none' } } }), '');
});
