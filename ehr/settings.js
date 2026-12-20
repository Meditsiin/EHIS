import { staff } from './care-teams.js';
import { canTeamwork } from './teamwork.js';
import { hospitals, bedDepartments } from './wards.js';
import { triageSystems, triageTargetMinutes, doctorMinutesKey } from './emergency.js';

// Environments with fictional data, where the shared demo password and the ID-card and phone sign-in stand-ins work.
export const demoSignInEnvironments = ['development', 'test', 'demo'];
export const localAiEnvironments = ['development', 'test'];
// 2026-12-12: id, name, standard USD per million input/output tokens, EKI overall (all seven tests).
// https://moodupuu.eki.ee/ · https://developers.openai.com/api/docs/pricing · https://platform.claude.com/docs/en/about-claude/pricing
const claudeModels = [
  ['claude-haiku-5-5', 'Claude Haiku 5.5', 0.1, 0.5, 39.86],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5', 2, 10, 52.08],
  ['claude-opus-5-5', 'Claude Opus 5.5', 4, 20, 63.68],
  ['claude-opus-5', 'Claude Opus 5', 5, 25, 64.10],
  ['claude-fable-5-2', 'Claude Fable 5.2', 8, 40, 74.58],
];
const gptModels = [
  ['gpt-6-luna', 'GPT-6 Luna', 0.1, 0.5, 61.98],
  ['gpt-6.1-terra', 'GPT-6.1 Terra', 1, 5, 67.57],
  ['gpt-6-sol', 'GPT-6 Sol', 2, 10, 69.16],
  ['gpt-6.2-sol', 'GPT-6.2 Sol', 2, 10, 63.91],
  ['gpt-5.6-sol', 'GPT-5.6 Sol', 5, 30, 71.26],
  ['gpt-6.2-astra', 'GPT-6.2 Astra', 8, 40, 77.00],
];

// Without a provider, include historical model labels for audit entries and saved summaries.
function aiModels({ aiProvider, aiModel } = {}) {
  if (aiProvider === undefined) return [...claudeModels, ...gptModels];
  // Keep existing GPT-6.2 Sol configurations working. GPT-6 Sol scores higher at the same price.
  if (aiProvider === 'codex' || aiProvider === 'openai') return gptModels.filter(([id]) => id !== 'gpt-6.2-sol' || id === aiModel);
  if (aiProvider === 'claude-code' || aiProvider === 'anthropic') return claudeModels;
  return [];
}

// Organisation settings. A setting added here appears on the administration page and is validated by the server.
export const settingDefinitions = {
  defaultLanguage: {
    label: 'Default language', description: 'Used until a person chooses a language in their profile.', default: 'browser',
    options: () => [['browser', 'Follow browser language'], ['en', 'English'], ['et', 'Eesti']],
  },
  defaultHospitalId: { label: 'Default hospital', default: hospitals[0].id, options: () => hospitals.map(item => [item.id, item.label]) },
  defaultWardId: {
    label: 'Default ward', default: '',
    options: () => [['', 'No default ward'], ...bedDepartments().flatMap(department => department.wards.map(ward => [ward.id, ward.label]))],
  },
  identificationCheck: {
    label: 'Wristband check in the emergency department', description: 'Triage and departure stop until the patient’s wristband code is scanned or typed and matches the record.', default: 'required',
    options: () => [['required', 'Required'], ['off', 'Not required']],
  },
  sessionDays: { label: 'Session length', description: 'How long a sign-in lasts. A change applies from the next sign-in.', default: 1, min: 1, max: 7, unit: 'days' },
  // r1-security: sign-in, inactivity, access and monitoring rules. Roles and people can override the inactivity time.
  idleMinutes: { label: 'Sign out after inactivity', description: 'Minutes without activity before a person is signed out. A role or a person can have their own time.', default: 30, min: 1, max: 720, unit: 'minutes' },
  signInAttempts: { label: 'Failed sign-ins before a 15-minute lock', default: 5, min: 3, max: 20 },
  twoFactor: {
    label: 'Two-factor sign-in', description: 'A one-time code from an authenticator app (TOTP) after the password. ID-card sign-in counts as two factors.', default: 'off',
    options: () => [['off', 'Not required'], ['admins', 'Required for administrators'], ['all', 'Required for everyone']],
  },
  changeReason: { label: 'Reason for changing saved data', default: 'optional', options: () => [['optional', 'Optional'], ['required', 'Required']] },
  breakGlassHours: { label: 'Chart access after giving a reason (hours)', description: 'How long a chart outside the care team or ward stays readable after the reason is logged. For a patient in hospital the access lasts until the end of that stay.', default: 8, min: 1, max: 72 },
  alertReasonOpenings: { label: 'Flag charts opened with a reason by one person per hour', default: 5, min: 2, max: 200 },
  alertEmergencyOpenings: { label: 'Flag emergency access by one person per day', default: 3, min: 1, max: 100 },
  alertPatientViewers: { label: 'Flag one patient opened by different people per day', default: 6, min: 2, max: 200 },
  alertFailedSignIns: { label: 'Flag failed sign-ins per account or address in 15 minutes', default: 3, min: 1, max: 100 },
  alertRefusals: { label: 'Flag refused requests by one person per hour', default: 10, min: 1, max: 500 },
  // Hours until a referral of each priority is due; referrals are ranked by priority, then by age.
  referralHoursUrgent: { label: 'Urgent referrals due within (hours)', default: 2, min: 1, max: 24 },
  referralHoursSameDay: { label: 'Same-day referrals due within (hours)', default: 8, min: 1, max: 24 },
  referralHoursRoutine: { label: 'Routine referrals due within (hours)', default: 72, min: 1, max: 720 },
  // R6: the balance day and its shifts start here (`/12`: two 12-hour shifts); the flowsheet, lab results and intensive care tables follow the direction.
  fluidBalanceDayStart: {
    label: 'Nursing shifts', description: 'Fluid balance is totalled per shift and per 24 hours from the first shift start. Handovers follow the same shifts.', default: '08:00/12',
    options: () => [['06:00', '3 × 8 h from 06:00'], ['07:00', '3 × 8 h from 07:00'], ['08:00', '3 × 8 h from 08:00'], ['06:00/12', '2 × 12 h from 06:00'], ['07:00/12', '2 × 12 h from 07:00'], ['08:00/12', '2 × 12 h from 08:00']],
  },
  timelineDirection: { label: 'Timeline direction', description: 'Order of the time columns in the flowsheet, lab results and intensive care tables.', default: 'newest', options: () => [['newest', 'Newest first'], ['oldest', 'Oldest first']] },
  // Emergency department time limits: the board marks a patient over target when waiting longer.
  edTriageMinutes: { label: 'Triage within (minutes)', description: 'Arrived patients waiting longer for triage are marked over target on the emergency board.', default: triageTargetMinutes, min: 1, max: 240, unit: 'minutes' },
  ...Object.fromEntries(triageSystems.flatMap(system => system.levels.map(level => [doctorMinutesKey(system.id, level.level), { label: `Minutes to a doctor · ${system.label} · ${level.label}`, default: level.minutes, min: 0, max: 1440, unit: 'minutes' }]))),
  // SIM17: "Call trauma team" on an emergency visit sends these people one urgent message about the patient.
  // Only staff who receive patient messages (teamwork canTeamwork); one ineligible recipient would refuse the whole call.
  traumaTeamIds: { label: 'Trauma team', description: 'Call trauma team on an emergency visit sends an urgent message about the patient to these people.', default: [], list: true, staff: true, maxItems: 20 },
  edExtraFlags: { label: 'Additional patient characteristics', description: 'Extra characteristics offered in the emergency department, separated by commas.', default: [], list: true, maxItems: 10 },
  // r5: the data fields printed on Code 128 wristbands and labels.
  wristbandBarcode: { label: 'Wristband barcode', description: 'What the barcode on wristbands and patient labels carries. The emergency department wristband check reads the record number.', default: 'recordNumber', options: () => [['recordNumber', 'Record number'], ['personalCode', 'Personal identification code']] },
  labelBirthDate: { label: 'Birth date on wristbands', default: 'show', options: () => [['show', 'Show'], ['hide', 'Hide']] },
  labelAllergies: { label: 'Allergies on wristbands', default: 'show', options: () => [['show', 'Show'], ['hide', 'Hide']] },
  labelLocation: { label: 'Ward and bed on labels', default: 'show', options: () => [['show', 'Show'], ['hide', 'Hide']] },
  criticalResultMinutes: { label: 'Escalate unacknowledged critical results after (minutes)', default: 30, min: 1, max: 240 },
  criticalResultDoctor: { label: 'Duty doctor for critical results', default: 'demo-siim', options: () => staff.filter(person => person.role === 'doctor').map(person => [person.id, person.name]) },
  // Deterioration rules (ehr/deterioration.js): NEWS2 trigger, KDIGO creatinine rise and the sepsis screen.
  news2Trigger: { label: 'NEWS2 alert at or above', description: 'A score at this level, or any single parameter scoring 3, creates a work item for the responsible doctor and the patient’s nurse and a chart banner.', default: 5, min: 1, max: 20 },
  akiRise: { label: 'Creatinine rise within 48 hours (µmol/L)', description: 'KDIGO acute kidney injury: 26.5 µmol/L.', default: 26.5, min: 5, max: 200, step: 0.1 },
  akiRatio: { label: 'Creatinine rise over the lowest value of 7 days (times)', description: 'KDIGO acute kidney injury: 1.5 times.', default: 1.5, min: 1.1, max: 5, step: 0.1 },
  sepsisCrp: { label: 'Sepsis screen: CRP at or above (mg/L)', default: 50, min: 5, max: 500 },
  sepsisLactate: { label: 'Sepsis screen: lactate at or above (mmol/L)', default: 2, min: 1, max: 20, step: 0.1 },
  // AI assistant (server/ehr-ai.mjs). The API keys are set apart from these settings, because every user receives them.
  aiProvider: {
    label: 'AI service', description: 'Claude Code and Codex use the Claude or ChatGPT account signed in on the server for testing. The Anthropic and OpenAI APIs need an API key.', default: 'off',
    options: ({ environment } = {}) => [['off', 'Off'], ...(environment === undefined || localAiEnvironments.includes(environment)
      ? [['claude-code', 'Claude Code on the server (testing)'], ['codex', 'Codex on the server (testing)']] : []), ['anthropic', 'Anthropic API'], ['openai', 'OpenAI API']],
  },
  aiModel: {
    label: 'AI model', description: 'Cheapest first. Standard API prices in USD per million input / output tokens and the EKI Estonian score. Subscription usage may differ.', default: 'claude-opus-5-5',
    options: aiModels,
  },
  codexEffort: {
    label: 'Codex reasoning effort', default: 'auto',
    options: () => [['auto', 'Automatic by task'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']],
  },
  dictation: {
    label: 'Dictation in note editors', description: 'A speech model of the OpenAI API writes down dictated speech; the audio is sent to OpenAI. Dictation is shown only while the AI assistant is on and an OpenAI API key is saved.', default: 'gpt-transcribe',
    options: () => [['gpt-transcribe', 'GPT Transcribe'], ['gpt-live-transcribe', 'GPT Live Transcribe'], ['off', 'Off']],
  },
};

export const settingGroups = [
  { label: 'Language', settings: ['defaultLanguage'] },
  { label: 'Account defaults', description: 'For people without their own hospital choice or an assigned ward.', settings: ['defaultHospitalId', 'defaultWardId'] },
  { label: 'Patient identification', settings: ['identificationCheck'] },
  { label: 'Sign-in', settings: ['sessionDays', 'idleMinutes', 'signInAttempts', 'twoFactor'] },
  { label: 'Data protection', settings: ['changeReason', 'breakGlassHours'] },
  { label: 'Security monitoring', description: 'Rules that mark unusual activity in the audit log.', settings: ['alertReasonOpenings', 'alertEmergencyOpenings', 'alertPatientViewers', 'alertFailedSignIns', 'alertRefusals'] },
  { label: 'Referral priorities', description: "How soon a referral of each priority is due in the recipient's tasks.", settings: ['referralHoursUrgent', 'referralHoursSameDay', 'referralHoursRoutine'] },
  { label: 'Nursing chart', settings: ['fluidBalanceDayStart', 'timelineDirection'] },
  { label: 'Emergency department', description: 'Time limits on the emergency board: triage after arrival, then the time to a doctor for each triage level.', settings: ['edTriageMinutes', ...triageSystems.flatMap(system => system.levels.map(level => doctorMinutesKey(system.id, level.level))), 'edExtraFlags', 'traumaTeamIds'] },
  { label: 'Labels and wristbands', description: 'Data fields printed with Code 128 barcodes.', settings: ['wristbandBarcode', 'labelBirthDate', 'labelAllergies', 'labelLocation'] },
  { label: 'AI assistant', description: 'Chat, summaries, note formatting and diagnosis suggestions send text to the selected service. Configure chat models and thinking effort under Roles.', settings: ['aiProvider', 'aiModel', 'codexEffort', 'dictation'] },
  { label: 'Deterioration alerts', description: 'When observations and results warn of deterioration, acute kidney injury or sepsis.', settings: ['criticalResultMinutes', 'criticalResultDoctor', 'news2Trigger', 'akiRise', 'akiRatio', 'sepsisCrp', 'sepsisLactate'] },
];

export const defaultSettings = Object.fromEntries(Object.entries(settingDefinitions).map(([key, definition]) => [key, definition.default]));

export const chatEfforts = settingDefinitions.codexEffort.options().slice(1);
export const chatModels = [['default', 'Organisation default'], ...aiModels()];

// Only assigned clinical roles grant chat access. Combine grants per model so an
// effort limit from one role cannot raise another role's limit on a different model.
export function chatOptions(user, roles, settings) {
  if (!user?.baseRoles?.length || !settings?.aiProvider || settings.aiProvider === 'off') return [];
  const assigned = roles.filter(role => role.basedOn && user.roles.includes(role.id));
  const levels = chatEfforts.map(([value]) => value);
  const cap = settings.aiProvider === 'codex' && settings.codexEffort && settings.codexEffort !== 'auto'
    ? levels.indexOf(settings.codexEffort) : levels.length - 1;
  return aiModels(settings).flatMap(([id, name]) => {
    const grants = assigned.filter(role => (role.chatModels ?? ['default']).some(model => (model === 'default' ? settings.aiModel : model) === id));
    if (!grants.length) return [];
    const maximum = Math.min(cap, Math.max(...grants.map(role => levels.indexOf(role.chatEffort ?? 'medium'))));
    return [{ id, name, efforts: levels.slice(0, maximum + 1) }];
  });
}

// Returns the reason a value is refused, or null when it is valid.
export function settingError(key, value, context) {
  const definition = settingDefinitions[key];
  if (definition.staff) return Array.isArray(value) && value.length <= definition.maxItems && new Set(value).size === value.length && value.every(id => staff.some(person => person.id === id && canTeamwork(person))) ? null : 'Choose staff members from the list.';
  if (definition.list) return Array.isArray(value) && value.length <= definition.maxItems && value.every(item => typeof item === 'string' && item.trim() === item && item.length >= 1 && item.length <= 40 && !/[\u0000-\u001f\u007f,]/.test(item)) && new Set(value.map(item => item.toLocaleLowerCase())).size === value.length ? null : `Enter at most ${definition.maxItems} different entries of 1 to 40 characters, separated by commas.`;
  if (definition.options) return definition.options(context).some(([id]) => id === value) ? null : 'Choose one of the listed options.';
  if (definition.step) return Number.isFinite(value) && Number.isInteger(Math.round(value / definition.step * 1e6) / 1e6) && value >= definition.min && value <= definition.max ? null : `Enter a number from ${definition.min} to ${definition.max}.`;
  return Number.isInteger(value) && value >= definition.min && value <= definition.max ? null : `Enter a whole number from ${definition.min} to ${definition.max}.`;
}
