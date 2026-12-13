// SIM11 package F: weekday repeats, fluid restriction, referral access, KRT pause, transplant candidacy and dialysis on holidays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { weekdayTimes, validWeekdays } from '../ehr/orders.js';
import { checkDiet } from '../ehr/nursing.js';
import { needsAccessReason } from '../ehr/access-log.js';
import { krtPaused } from '../ehr/nephrology.js';
import { checkValues } from '../ehr/specialties.js';
import { templateSlots, seedTemplates } from '../ehr/outpatient.js';
import { patientRecords } from '../ehr/model.js';

test('weekday repeats keep the Tallinn clock time on the chosen weekdays', () => {
  // Monday 7 Dec 2026 08:00 Tallinn, then Wednesday and Friday.
  assert.deepEqual(weekdayTimes('2026-12-07T06:00:00.000Z', [1, 3, 5], 4), ['2026-12-07T06:00:00.000Z', '2026-12-09T06:00:00.000Z', '2026-12-11T06:00:00.000Z', '2026-12-14T06:00:00.000Z']);
  assert.equal(validWeekdays([1, 3, 5]), true);
  for (const value of [[], [0], [1, 1], ['1'], null]) assert.equal(validWeekdays(value), false);
});

test('a diet carries an optional 24-hour fluid restriction', () => {
  const now = '2026-12-04T10:30:00+02:00', from = '2026-12-04T10:00:00+02:00';
  assert.equal(checkDiet({ diet: 'Renal diet', from, fluidLimitMl: 1000 }, now).fluidLimitMl, 1000);
  assert.equal(checkDiet({ diet: 'Diet as tolerated', from }, now).fluidLimitMl, null);
  for (const fluidLimitMl of [100, 6000, 1.5]) assert.throws(() => checkDiet({ diet: 'Renal diet', from, fluidLimitMl }, now), /fluid restriction/);
});

test('an open consultation addressed to the user needs no access reason', () => {
  const record = patientRecords[0], user = { id: 'demo-consultant', role: 'doctor' };
  const referral = { patientId: record.patient.id, targetType: 'colleague', targetId: user.id, status: 'Requested' };
  assert.equal(needsAccessReason(user, record, { referrals: [referral], assignments: [], teams: [] }), false);
  assert.equal(needsAccessReason(user, record, { referrals: [{ ...referral, status: 'Completed' }], assignments: [], teams: [] }), true);
});

test('the KRT pause follows the latest therapy event, and a refused transplant candidacy needs its reason', () => {
  const at = hour => `2026-12-04T0${hour}:00:00.000Z`;
  const item = { entries: [{ time: at(1), event: 'Therapy started' }, { time: at(3), event: 'Paused' }, { time: at(4), event: 'Hourly CRRT balance' }] };
  assert.equal(krtPaused(item), true);
  assert.equal(krtPaused({ entries: [...item.entries, { time: at(5), event: 'Resumed' }] }), false);
  const base = { plan: 'Haemodialysis', responsibleId: 'demo-andres' };
  const context = { people: [{ id: 'demo-andres', role: 'doctor' }] };
  assert.throws(() => checkValues('kidneyReplacement', { ...base, transplantCandidacy: 'Not a candidate' }, context), /candidacy decision/);
  assert.equal(checkValues('kidneyReplacement', { ...base, transplantCandidacy: 'Not a candidate', candidacyReason: 'Severe heart failure' }, context).candidacyReason, 'Severe heart failure');
});

test('dialysis stations open on public holidays; other clinics do not', () => {
  const dialysis = seedTemplates.find(item => item.id === 'TPL-RILEY-HD2'), other = seedTemplates.find(item => item.clinic !== 'Dialysis' && item.weekdays.includes(5));
  assert.equal(templateSlots(dialysis, '2026-12-25').length > 0, true);
  assert.deepEqual(templateSlots(other, '2026-12-25'), []);
});
