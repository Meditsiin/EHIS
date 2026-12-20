import test from 'node:test';
import assert from 'node:assert/strict';
import { weekdayTimes, validWeekdays } from '../ehr/orders.js';
import { checkDiet } from '../ehr/nursing.js';
import { needsAccessReason } from '../ehr/access-log.js';
import { checkValues } from '../ehr/specialties.js';
import { patientRecords } from '../ehr/model.js';

test('renal care: weekday repeats, fluid restriction, consultation access and transplant candidacy', () => {
  // Monday 7 Dec 2026 08:00 Tallinn, then Wednesday and Friday.
  assert.deepEqual(weekdayTimes('2026-12-07T06:00:00.000Z', [1, 3, 5], 4), ['2026-12-07T06:00:00.000Z', '2026-12-09T06:00:00.000Z', '2026-12-11T06:00:00.000Z', '2026-12-14T06:00:00.000Z']);
  assert.equal(validWeekdays([1, 3, 5]), true);
  for (const value of [[], [1, 1], ['1']]) assert.equal(validWeekdays(value), false);
  const now = '2026-12-04T10:30:00+02:00', from = '2026-12-04T10:00:00+02:00';
  assert.equal(checkDiet({ diet: 'Renal diet', from, fluidLimitMl: 1000 }, now).fluidLimitMl, 1000);
  for (const fluidLimitMl of [100, 6000]) assert.throws(() => checkDiet({ diet: 'Renal diet', from, fluidLimitMl }, now), /fluid restriction/);
  const record = patientRecords[0], user = { id: 'demo-consultant', role: 'doctor' };
  const referral = { patientId: record.patient.id, targetType: 'colleague', targetId: user.id, status: 'Requested' };
  assert.equal(needsAccessReason(user, record, { referrals: [referral], assignments: [], teams: [] }), false, 'an open consultation addressed to the user');
  assert.equal(needsAccessReason(user, record, { referrals: [{ ...referral, status: 'Completed' }], assignments: [], teams: [] }), true);
  const base = { plan: 'Haemodialysis', responsibleId: 'demo-andres', transplantCandidacy: 'Not a candidate' }, context = { people: [{ id: 'demo-andres', role: 'doctor' }] };
  assert.throws(() => checkValues('kidneyReplacement', base, context), /candidacy decision/);
  assert.equal(checkValues('kidneyReplacement', { ...base, candidacyReason: 'Severe heart failure' }, context).candidacyReason, 'Severe heart failure');
});
