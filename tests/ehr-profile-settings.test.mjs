import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { defaultPatientScope } from '../ehr/patient-list.js';
import { initialSchedule } from '../ehr/outpatient.js';
import { profileFields } from '../ehr/profile-settings.js';
import { translate } from '../ehr/i18n.js';

test('work and display choices follow the role and are translated', () => {
  const doctor = { role: 'doctor', id: 'demo-andres' };
  const fields = profileFields(doctor);
  for (const [label, choices] of Object.values(fields)) {
    for (const key of [label, ...(choices || []).map(([, name]) => name)]) assert.notEqual(translate('et', key), key);
  }
  assert.ok(fields.calendarRange && fields.taskScope && fields.patientScope && fields.chartTab);
  assert.deepEqual(profileFields({ role: 'laboratory' }).theme[1].map(([value]) => value), ['light', 'dark']);
  assert.equal(profileFields({ role: 'laboratory' }).patientScope, undefined);
  assert.equal(profileFields({ role: 'radiologist' }).calendarRange, undefined);
  assert.equal(profileFields({ ...doctor, workingRole: 'nurse' }).calendarRange, undefined);
  for (const patientScope of ['mine', 'ward', 'all']) {
    assert.equal(defaultPatientScope([], { ...doctor, preferences: { patientScope } }, {}), patientScope);
  }
  assert.equal(defaultPatientScope([], { ...doctor, preferences: { patientScope: 'team' } }, {}), 'mine');
  for (const calendarRange of ['day', 'week', 'month']) {
    assert.equal(initialSchedule({ ...doctor, preferences: { calendarRange } }).range, calendarRange);
  }
});

test('one profile save updates personal defaults, case settings and note phrases only for the owner', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as(), nurse = await app.as('demo-jaana');
    const profile = { hospitalId: 'central', avatar: null };
    const viewDefaults = { chartTab: 'lab', calendarRange: 'day', patientScope: 'ward', taskScope: 'ward', theme: 'dark', textSize: 'large', density: 'compact', messageDuration: 'brief', patientBadges: false, teamBadges: false };
    const phrases = [{ code: 'review', text: 'Fictional review.' }];
    const caseNotifications = { admittedOutpatient: false, longOutpatient: true, openCase: false };
    await doctor('/profile/preferences', 'PUT', { showHolidays: false });
    const saved = await doctor('/profile', 'PUT', { ...profile, viewDefaults, phrases, caseNotifications });
    assert.equal(saved.status, 200);
    for (const bad of [null, [], { wardId: '4a' }, { theme: 'invalid' }, { theme: true }, { density: 'tiny' }, { teamBadges: 'no' }, { textSize: 1 }, { taskScope: 'invalid' }, { chartTab: 'admin' }, { patientScope: 'colleague' }, { calendarRange: ['week'] }]) {
      assert.equal((await doctor('/profile', 'PUT', { ...profile, viewDefaults: bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await nurse('/profile', 'PUT', { ...profile, caseNotifications })).status, 403);
    assert.equal((await nurse('/profile', 'PUT', { ...profile, viewDefaults: { calendarRange: 'day' } })).status, 400);
    assert.equal((await doctor('/profile', 'PUT', { ...profile, viewDefaults: { textSize: 'small' }, phrases: [...phrases, ...phrases] })).status, 400);
    assert.equal((await doctor('/profile', 'PUT', { ...profile, caseNotifications: { openCase: true } })).status, 400);
    const again = await app.as();
    const user = (await again('/workspace')).data.currentUser;
    assert.deepEqual(user.preferences, { showHolidays: false, ...viewDefaults });
    assert.deepEqual(user.phrases, phrases);
    assert.deepEqual(user.caseNotifications, caseNotifications);
    const nurseWorkspace = (await nurse('/workspace')).data;
    assert.equal(nurseWorkspace.currentUser.preferences?.theme, undefined);
    const other = nurseWorkspace.demoUsers.find(person => person.id === user.id);
    assert.equal(other.preferences, undefined);
    assert.equal(other.phrases, undefined);
    assert.equal(other.caseNotifications, undefined);
    const cleared = await doctor('/profile', 'PUT', { ...profile, phrases: [], viewDefaults: { patientScope: '', taskScope: '' } });
    assert.deepEqual(cleared.data.currentUser.phrases, []);
    assert.equal(cleared.data.currentUser.preferences.chartTab, 'lab');
    assert.equal(cleared.data.currentUser.preferences.theme, 'dark');
  } finally { await app.close(); }
});
