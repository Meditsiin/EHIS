import { navigationFor, workingRoleFor } from './navigation.js';

// The profile and API offer the same choices for the proposed working role.
export const taskScopes = [['assigned', 'My tasks'], ['mine', 'My patients'], ['ward', 'All ward tasks']];
export function profileFields(user) {
  const areas = navigationFor(user, 'clinician').map(area => area.id);
  const fields = {};
  if (areas.includes('patients')) {
    fields.patientScope = ['Patient list scope', [['', 'Automatic'], ['mine', 'My patients'], ['team', 'My teams'], ['ward', 'My unit'], ['all', 'All patients']]];
    fields.chartTab = ['Open charts on', [['chart', 'Summary'], ['documentation', 'Documentation'], ['medications', 'Medications'], ['lab', 'Lab results']]];
  }
  if (areas.includes('tasks') || workingRoleFor(user) === 'physiotherapist') {
    fields.taskScope = ['Task list scope', [['', 'Role default'], ...taskScopes]];
  }
  if (areas.includes('schedule')) fields.calendarRange = ['Appointment calendar', [['week', 'Week'], ['day', 'Day'], ['month', 'Month']]];
  fields.theme = ['Theme', [['light', 'Light'], ['dark', 'Dark']]];
  fields.density = ['Display density', [['standard', 'Standard'], ['compact', 'Compact'], ['spacious', 'Spacious']]];
  fields.textSize = ['Text size', [['normal', 'Normal'], ['small', 'Small'], ['large', 'Large']]];
  fields.messageDuration = ['Routine messages', [['standard', '5 seconds'], ['brief', '2 seconds'], ['extended', '10 seconds']]];
  if (areas.includes('patients')) fields.patientBadges = ['Show new patient counts in the sidebar'];
  if (areas.includes('teamwork')) fields.teamBadges = ['Show unread team notice counts in the sidebar'];
  return fields;
}

export function checkViewDefaults(user, changes, fail) {
  const fields = profileFields(user);
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) fail(400, 'Choose valid profile settings.');
  for (const [key, value] of Object.entries(changes)) {
    if (!Object.hasOwn(fields, key)) fail(400, 'Choose valid profile settings.');
    const [, options] = fields[key];
    if (options ? !options.some(([choice]) => choice === value) : typeof value !== 'boolean') fail(400, 'Choose valid profile settings.');
  }
  return changes;
}
