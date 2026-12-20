import { queueSearch, cancelSearch } from './catalogue-client.js';
// r4 browser views: header alerts and fields, extra patient details, scores, the body diagram, prior cases from the
// legacy archive, overview and score configuration, prescription-change notices, task tools, polling and deep links.
// installPatientCase receives the app helpers once; the exported renderers return HTML for app.js to place.
import { t, recordText, getLanguage, localeTag } from './i18n.js';
import { getDemoNow, tallinnDate, activeObservationPlan, emptyListText } from './model.js';
import { activeEncounter } from './adt.js';
import { staff, canAdminister, defaultNurse } from './care-teams.js';
import { wristbandCode, noteTemplate } from './emergency.js';
import { icd10Name, findIcd10 } from './icd10.js';
import { implantsOf, isIntensiveCare } from './or-icu.js';
import { activeIsolation } from './infection-oncology.js';
import { documentationTypes, caseForm, documentTemplate } from './documents.js';
import { documentAccessLevel, fieldAccessLevel, allows, canAssignPatientTask, canRecordAssessment, releasesRecords } from './permissions.js';
import { study, observerOrderForTask, canWrite as canWriteSpecialty, kinds as specialtyKinds } from './specialties.js';
import { enabledScores, scoreCatalogue, findScore, asqFollowUp, calculateScore, partialScore, prefillScore, prefillSources, recordedScore, scoreAdvice, scoreItemAdvice } from './scores.js';
import { openScoreEditor } from './score-editor.js';
import { taskOccurrenceLimit } from './nursing.js';
import {
  insuranceAt, caseDetails, caseDetailTypes, caseDetail, ageParts, admissionKind, caseDuration, patientAlerts, allergyEntries, isSevereAllergy, overviewIcons, overviewFields, hourUnitChoices, defaultOverview,
  nextOccurrences, bmiOf, bodyViews, markKinds, pressureCategories, woundBeds, exudateLevels, bodyRegion, prescriptionNotices, allergenCatalogue, decidesLimits, limitsDecision, treatmentLimits, observationTimesEvery, taskNeedsOutcome,
} from './patient-case.js';
import { addButton, inputValue, h, r, field, select, searchableSelect, footer, errorBox, showError, icon, sectionHeader, decimal, decimalText, decimalInput } from './views.js';
import { patientPicker } from './patient-search.js';
import { staffPicker, setStaffPickerExcluded, setStaffPickerValues } from './staff-search.js';
import { parseDateInput } from './date-input.js';

let app = null, lastWorkspace = '', workspaceTag;
const config = () => app.state.patientCase || { overview: { ...defaultOverview, version: 0 }, scores: { disabled: [], custom: [], version: 0 }, notices: { seenAt: null, enabled: true } };
const user = () => app.state.currentUser;
const canRecord = () => app.state.role === 'clinician' && canAssignPatientTask(user());
// SIM16: the social worker records no scores (server: recordsScores).
const canRecordScores = () => canRecord() && canRecordAssessment(user());
const day = value => app.date(value + 'T12:00:00Z', { year: 'numeric' });
const encounterOf = record => record.encounters.find(item => item.id === app.state.encounterId)?.id ?? activeEncounter(record)?.id ?? record.encounters[0]?.id ?? null;

// ---- Age: months and days under one year ----
// A newborn counts hours from the recorded birth time over the first three days, then days over the first month.
export function ageLabel(patient, birthTime = null) {
  const parts = ageParts(patient.dob);
  if (!parts || parts.years >= 1) return null;
  const hours = birthTime ? Math.floor((Date.parse(getDemoNow()) - Date.parse(birthTime)) / 3600000) : NaN;
  if (hours >= 0 && hours < 72) return t('{hours} h', { hours });
  if (!parts.months) return t('{days} d', { days: parts.days });
  return t('{months} mo {days} d', { months: parts.months, days: parts.days });
}

// ---- Header: configured fields and alert icons that expand on click ----
const symbols = { allergy: '⚠', disability: '♿', implant: '⚙', directives: '⚑', critical: '✚', study: '⚗' };
const headerIcons = overviewIcons.filter(([id]) => !['conditions', 'forms'].includes(id));
const alertLabels = Object.fromEntries(headerIcons);
function entryText(entry) {
  if (entry.code) return `${h(entry.code)} · ${h(icd10Name(entry.code, getLanguage()))}`;
  const decided = entry.date ? ` <span class="muted">· ${h(t('decided {time} by {name}', { time: /T/.test(entry.date) ? app.stamp(entry.date) : day(entry.date), name: entry.by || '–' }))}${entry.confirmedBy ? ' · ' + h(t('confirmed by {name}', { name: entry.confirmedBy })) : ''}${entry.consiliumId ? ' · ' + h(t('Consilium')) + ' ' + h(entry.consiliumId) : ''}</span>` : '';
  return `${entry.user ? h(entry.text) : r(entry.text)}${entry.detail ? ` <span class="muted">· ${h(entry.detail)}</span>` : ''}${decided}`;
}
// The header names the substances, severe ones first. Reactions and everything that does not fit open on click.
export function allergyBadge(patient, most) {
  const entries = allergyEntries(patient).toSorted((a, b) => Number(isSevereAllergy(b)) - Number(isSevereAllergy(a))), severe = entries.filter(isSevereAllergy).length;
  const short = (text, length) => text.length > length ? text.slice(0, length - 1).trimEnd() + '…' : text;
  const names = entries.slice(0, most).map(entry => short(recordText(entry.allergen.replace(/\s*\(ATC [^)]*\)$/, '')), 20));
  const [first] = entries, reaction = entries.length === 1 && most > 1 && (first.reaction && first.reaction !== 'Unknown' ? recordText(first.reaction).toLocaleLowerCase() : first.reactionDetails && recordText(first.reactionDetails));
  return `${severe ? symbols.allergy + ' ' : ''}${t(entries.length === 1 ? 'Allergy' : 'Allergies')}: ${names.join(', ')}${reaction ? ` (${short(reaction, 24)})` : ''}${entries.length > most ? ` +${entries.length - most}` : ''}`
    + (severe && most > 1 ? ` · ${t('Severe')}${entries.length > 1 ? ` (${severe})` : ''}` : '');
}
function fieldChips(record) {
  const { patient } = record, fields = config().overview.fields, encounter = activeEncounter(record), chips = [], details = [];
  let duration = '';
  const chip = (text, tone = '', secondary = false, title = '') => (secondary ? details : chips).push(`<span class="pc-chip ${tone}"${title ? ` title="${h(title)}"` : ''}>${text}</span>`);
  if (fields.includes('caseKind')) { const kind = admissionKind(record, encounter); if (kind) chip(h(t(kind === 'Emergency' ? 'Emergency case' : 'Elective case')), kind === 'Emergency' ? 'red' : '', kind !== 'Emergency'); }
  if (fields.includes('duration')) { const span = caseDuration(record, config().overview); if (span) { const full = span.unit === 'hours' ? t('{hours} h in care', { hours: span.value }) : t('Day {day} · {beds} bed days', { day: span.value, beds: span.bedDays }); duration = `<span class="header-patient-duration" title="${h(full)}">${h(span.unit === 'hours' ? full : t('Day {day}', { day: span.value }))}</span>`; if (span.unit !== 'hours') chip(h(full), '', true); } }
  if (fields.includes('insurance') && app.state.role === 'clinician' && !record.restricted && fieldAccessLevel(user(), 'personalCode') !== 'none') {
    const insurance = insuranceAt(patient);
    const status = insurance?.status || 'Insurance unknown';
    const title = insurance ? t('EHIF insurance (demo)') + ' · ' + app.stamp(insurance.checkedAt) : t('EHIF: not checked');
    // Patient details keep the last check; the header names only a problem with the cover.
    if (status !== 'Insured') chip(h(t(status)), 'pc-insurance amber', false, title);
  }
  if (fields.includes('otherInsurance')) for (const item of caseDetail(patient, 'otherInsurance')) chip(h(item.insurer));
  if (fields.includes('bloodType') && patient.bloodType) chip(`${h(t('Blood type'))} ${r(patient.bloodType)}`);
  if (fields.includes('weightKg') && patient.weightKg) chip(h(`${patient.weightKg} kg`));
  if (fields.includes('heightCm') && patient.heightCm) chip(h(`${patient.heightCm} cm`));
  if (fields.includes('bmi') && bmiOf(patient)) chip(h(`BMI ${bmiOf(patient)}`));
  if (fields.includes('dob') && patient.dob) chip(h(day(patient.dob)));
  if (fields.includes('address') && patient.contact?.address) chip(h(patient.contact.address));
  if (fields.includes('phone') && patient.contact?.phone) chip(h(patient.contact.phone));
  if (fields.includes('email') && patient.contact?.email) chip(h(patient.contact.email));
  if (fields.includes('contacts')) for (const item of caseDetail(patient, 'contacts').filter(item => item.information !== 'No')) chip(`${h(item.name)} · ${r(item.role)}`);
  // A contact the patient refused information to is always shown, whatever the header configuration.
  if (!record.restricted && fieldAccessLevel(user(), 'contacts') !== 'none') for (const item of [patient.contact?.nextOfKin, ...caseDetail(patient, 'contacts')].filter(item => item?.information === 'No')) chip(h(t('No information: {name}', { name: item.name })), 'red');
  const studies = fields.includes('studies') ? caseDetail(patient, 'studies').map(item => `<span class="pc-chip">${h(item.study)}</span>`).join('') : '';
  if (fields.includes('nextOfKin') && patient.contact?.nextOfKin) chip(`${h(patient.contact.nextOfKin.name)} · ${r(patient.contact.nextOfKin.relation)}`);
  if (fields.includes('belongings')) { const stored = caseDetail(patient, 'belongings').filter(item => item.status === 'Stored').length; if (stored) chip(h(t('Belongings stored: {count}', { count: stored }))); }
  if (fields.includes('responsible') && encounter?.responsible) chip(h(encounter.responsible));
  // A patient who needs another language or an interpreter: visible to everyone before talking to them (N7).
  const language = caseDetail(patient, 'language');
  if (language && (language.interpreter === 'Yes' || language.language !== 'Estonian')) chip(h([t(language.language), language.interpreter === 'Yes' ? t('interpreter needed') : ''].filter(Boolean).join(' · ')), language.interpreter === 'Yes' ? 'red' : '', false, t('Language and interpreter'));
  return { primary: chips.join(''), secondary: details.join(''), duration, studies };
}
// Identity-row controls and the clinical badges beneath them.
export function headerStrip(record, badges = '', clinicalContext = '', primaryBadges = '') {
  if (!record) return { primary: '', secondary: '', newWindow: '' };
  if (isIntensiveCare(record.patient)) badges += `<button type="button" class="pc-chip" data-action="patient-details" title="${h(t('Care profile'))}">${h(t('Intensive care'))}</button>`;
  const alerts = patientAlerts(record, config().overview, implantsOf(app.state.orIcu?.operations || [])).filter(alert => Object.hasOwn(alertLabels, alert.kind));
  if (clinicalContext) alerts.sort((a, b) => Number(b.kind === 'directives') - Number(a.kind === 'directives'));
  const limits = treatmentLimits(record.patient);
  const icons = { primary: [], secondary: [] };
  for (const alert of alerts) {
    const label = t(alertLabels[alert.kind]), dnr = alert.kind === 'directives' && alert.entries.some(entry => entry.text === 'Do not attempt resuscitation');
    const severe = alert.kind === 'allergy' ? alert.entries.filter(entry => entry.severe).length : 0;
    const decision = alert.kind === 'directives' ? limitsDecision(record.patient) : '', summary = alert.entries.map(entry => entry.code ? entry.code : entry.user ? entry.text : recordText(entry.text)).join(', ') + (decision ? ' · ' + decision : '');
    let text = dnr ? 'DNR' : symbols[alert.kind];
    if (alert.kind === 'isolation') {
      // The organism badge already describes active register precautions. Keep independent types visible.
      const covered = new Set(activeIsolation(record.patient.id, app.state.infectionOncology?.rows || []).map(row => row.isolation));
      const extra = [...new Set(alert.entries.map(entry => entry.text))].filter(type => !covered.has(type));
      if (!extra.length) continue;
      text = extra.map(type => t(`${type} isolation`)).join(' · ');
    }
    if (alert.kind === 'allergy') text = `${label} (${alert.entries.length})` + (severe ? ` · ${symbols.allergy} ${t('Severe')} (${severe})` : '');
    if (clinicalContext && alert.kind === 'directives' && limits) text = [limits.dnr ? 'DNR' : '', ...limits.limitations.map(item => item === 'No intubation' ? 'DNI' : recordText(item))].filter(Boolean).join(' · ');
    const visible = alert.kind === 'allergy' ? `<span class="pc-alert-expanded">${h(allergyBadge(record.patient, 2))}</span><span class="pc-alert-compact">${h(allergyBadge(record.patient, 1))}</span>` : h(text);
    const accessible = alert.kind === 'isolation' ? text : (alert.kind === 'allergy' ? text : label) + ': ' + summary;
    const button = `<button type="button" class="pc-alert pc-alert-${alert.kind}${severe ? ' pc-alert-severe' : ''}" popovertarget="pc-pop-${alert.kind}" title="${h(accessible)}" aria-label="${h(accessible)}"><span aria-hidden="true">${visible}</span></button><div popover id="pc-pop-${alert.kind}" class="pc-popover"><strong>${h(label)}</strong><ul>${alert.entries.map(entry => `<li>${entry.severe ? `<strong class="pc-allergy-severe-entry">${symbols.allergy} ${h(t('Severe'))}</strong> · ` : ''}${entryText(entry)}</li>`).join('')}</ul><button type="button" class="text-button" data-action="${alert.kind === 'allergy' ? 'manage-allergies' : 'patient-details'}">${h(t(alert.kind === 'allergy' ? 'Allergies and drug reactions' : 'Patient details'))}</button></div>`;
    icons[alert.kind === 'study' ? 'primary' : 'secondary'].push(button);
  }
  // Without a badge nobody could tell "none known" from "nobody asked".
  if (config().overview.icons.includes('allergy') && !record.restricted && fieldAccessLevel(user(), 'allergies') !== 'none' && !allergyEntries(record.patient).length) {
    const asked = record.patient.allergies?.includes(emptyListText.allergies);
    icons.secondary.push(`<button type="button" class="pc-chip ${asked ? '' : 'amber'}" data-action="manage-allergies">${h(t(asked ? 'No known allergies' : 'Allergies not recorded'))}</button>`);
  }
  // SIM13 4N2: staff alerts lead the clinical badges, in words; the add path sits in the ⋯ details.
  const staffAlerts = caseDetail(record.patient, 'staffAlerts'), editAlerts = app.state.role === 'clinician' && !record.restricted && allows(user(), 'editPatient');
  if (staffAlerts.length) icons.secondary.unshift(`<button type="button" class="pc-alert pc-alert-staff" popovertarget="pc-pop-staff" title="${h(t('Staff alerts') + ': ' + staffAlerts.map(item => item.text).join('; '))}"><span aria-hidden="true">⚠ ${h(staffAlerts[0].text)}${staffAlerts.length > 1 ? ` +${staffAlerts.length - 1}` : ''}</span><span class="sr-only">${h(t('Staff alerts') + ': ' + staffAlerts.map(item => item.text).join('; '))}</span></button><div popover id="pc-pop-staff" class="pc-popover"><strong>${h(t('Staff alerts'))}</strong><ul>${staffAlerts.map(item => `<li>${h(item.text)}</li>`).join('')}</ul>${editAlerts ? `<button type="button" class="text-button" data-edit-detail="staffAlerts">${icon('edit')}${h(t('Change staff alerts'))}</button>` : ''}</div>`);
  const fields = fieldChips(record), moreLabel = h(t('More patient details'));
  const more = fields.secondary || clinicalContext ? `<button type="button" class="pc-chip" popovertarget="pc-pop-context" aria-label="${moreLabel}" title="${moreLabel}">⋯</button><div popover id="pc-pop-context" class="pc-popover"><strong>${h(t('Patient details'))}</strong>${clinicalContext}<div class="pc-context-fields">${fields.secondary}</div><button type="button" class="text-button" data-action="patient-details">${h(t('Patient details'))}</button>${editAlerts && !staffAlerts.length ? addButton('Staff alert', 'data-edit-detail="staffAlerts"') : ''}${editAlerts && !caseDetail(record.patient, 'isolation').length && !activeIsolation(record.patient.id, app.state.infectionOncology?.rows || []).length ? addButton('Isolation', 'data-edit-detail="isolation"') : ''}</div>` : '';
  return {
    primary: `${fields.duration}${primaryBadges}${fields.studies}${icons.primary.join('')}${more}`,
    secondary: `<div class="pc-header-strip">${icons.secondary.join('')}${badges}${fields.primary}</div>`,
    newWindow: `<button type="button" class="pc-chip pc-window" data-pc-window aria-label="${h(t('Open in a new window'))}" title="${h(t('Open in a new window'))}">⧉</button>`,
  };
}

// ---- Patient details: the extra rows, their editors and display ----
function columnText(column, value) {
  if (value === null || value === undefined || (Array.isArray(value) && !value.length)) return '';
  if (column.type === 'date') return day(value);
  if (column.type === 'partialDate') return value.length === 10 ? day(value) : h(value.split('-').reverse().join('.'));
  if (column.type === 'datetime') return app.stamp(value);
  if (column.type === 'consilium') { const item = (app.state.consilia || []).find(entry => entry.id === value); return item ? `${h(item.id)} · ${app.stamp(item.at)}${item.status ? ' · ' + r(item.status) : ''}` : h(value); }
  if (column.multi) return value.map(r).join(', ');
  if (column.type === 'naranjo') { const result = calculateScore(findScore({}, 'naranjo'), value); return `Naranjo ${h(result.display)} · ${h(t(result.band))}`; }
  if (column.key === 'timing' && value !== 'Unknown') return r(value + ' reaction');
  if (column.key === 'information') return value === 'No' ? `<span class="badge red">${h(t('No information'))}</span>` : h(t('May receive information'));
  return column.options ? r(value) : h(value);
}
const rowText = (definition, row) => definition.columns.map(column => columnText(column, row[column.key])).filter(Boolean).join(' · ');
export function caseDetailHtml(type, value) {
  const definition = caseDetails[type];
  if (value === null || value === undefined) return '';
  if (type === 'insurance') return `${h(t(value.status))}${value.basis ? ' · ' + h(t(value.basis)) : ''}${value.validUntil ? ' · ' + h(t('valid until {date}', { date: day(value.validUntil) })) : ''}<br><span class="small muted">${h(t(value.insurer))} · ${app.stamp(value.checkedAt)} · ${h(value.reference)} · ${h(t('Demo'))}</span>`;
  if (definition.number) return h(`${decimalText(value)} ${definition.number.unit}`);
  if (definition.single) return definition.columns.map(column => { const text = columnText(column, value[column.key]); return text ? `${h(t(column.label))}: ${text}` : ''; }).filter(Boolean).join('<br>');
  return value.map(row => rowText(definition, row)).join('<br>');
}
export function caseDetailRows(patient, row) {
  const record = app.records().find(item => item.patient.id === patient.id);
  const value = type => caseDetailHtml(type, caseDetail(patient, type)) || `<span class="muted">${h(t('Not recorded'))}</span>`;
  const kin = patient.contact?.nextOfKin;
  const enrolments = (record?.specialties || []).filter(item => item.kind === 'studyEnrolment');
  const studies = enrolments.map(item => `<div class="pc-study-summary"><button type="button" class="source-link" data-spc-record="${h(item.id)}">${h(t(study(item.values.studyId)?.label || item.values.studyId))}</button><br><span class="small">${h(t(item.status))}${item.values.consentDate ? ` · ${h(t('Consent date'))}: ${h(day(item.values.consentDate))}` : ''}</span></div>`).join('');
  const legacyStudies = caseDetail(patient, 'studies').length ? `<details open><summary>${h(t('Other recorded studies'))}</summary><dl>${row('Study', value('studies'), 'studies')}</dl></details>` : '';
  const studiesRow = row('Clinical studies', `${studies || (!legacyStudies ? `<span class="muted">${h(t('No clinical study enrolments.'))}</span>` : '')}${legacyStudies}<br><button type="button" class="text-button" data-spc-hub="research">${h(t('Manage clinical studies'))}</button>`, null, 'studies');
  const bmi = bmiOf(patient);
  // The header's isolation comes from the infection register too, so Patient details shows the same (N13).
  const isolated = activeIsolation(patient.id, app.state.infectionOncology?.rows || []);
  const register = isolated.length ? `<span class="small muted">${h(t('Infection register'))}:</span> ${isolated.map(item => `${h(recordText(item.agent))} · ${h(t(item.isolation))}`).join(', ')}` : '';
  const coverage = fieldAccessLevel(user(), 'personalCode') === 'none' ? null : insuranceAt(patient);
  const insurance = `${caseDetailHtml('insurance', coverage) || h(t('Insurance unknown'))}${app.state.role === 'clinician' && coverage ? `<br><button type="button" class="text-button" data-pc-ehif>${h(t('Check EHIF insurance (demo)'))}</button>` : ''}`;
  return [
    row('Height', value('heightCm') + (bmi ? ` · ${h(t('BMI {value}', { value: bmi }))}` : ''), 'heightCm'),
    `<dt>${h(t('EHIF insurance (demo)'))}</dt><dd>${insurance}</dd>`,
    ...['staffAlerts', 'otherInsurance', 'isolation', 'language', 'directives', 'disabilities'].map(type => type === 'directives' ? directivesRow(patient, row, value(type)) : type === 'isolation' && register ? row(caseDetails[type].label, (caseDetail(patient, type).length ? value(type) + '<br>' : '') + register, type) : row(caseDetails[type].label, value(type), type)),
    // The primary contact leads the contact persons; permission to receive information is recorded per person, never inferred.
    row('Primary contact person', kin ? `${h(kin.name)} · ${r(kin.relation)}${kin.phone ? ' · ' + h(kin.phone) : ''}${kin.information ? ' · ' + columnText({ key: 'information' }, kin.information) : ''}${kin.portalProxy ? ` · ${h(t('Portal proxy'))}` : ''}` : `<span class="muted">${h(t('Not recorded'))}</span>`, 'nextOfKin'),
    row(caseDetails.contacts.label, value('contacts'), 'contacts'),
    studiesRow,
    row(caseDetails.belongings.label, value('belongings'), 'belongings'),
  ];
}

export function observationSchedule(record, { editable = false, user = null, stamp = String } = {}) {
  const access = fieldAccessLevel(user, 'observationTimes');
  if (!record || record.restricted || access === 'none') return '';
  editable &&= access === 'write';
  const plan = activeObservationPlan(record), times = (record.patient.observationTimes || []).map(item => h(item.time)).join(' · ');
  const current = plan?.frequency ? `<p><strong>${h(t(plan.frequency))}</strong> · ${h(stamp(plan.at))}</p>` : '';
  return `<section class="panel"><div class="panel-header wrap"><h2>${h(t('Observation schedule'))}</h2>${editable ? `<button type="button" class="text-button" data-pc-observation-times="${h(record.patient.id)}">${icon('edit')}${h(t('Change routine times'))}</button>` : ''}</div><div class="panel-body stack">${current}<p class="small">${h(t('Routine observation times'))}: ${times || h(t('Not recorded'))}</p><p class="small muted">${h(t('Planned times for recording vital signs.'))}</p></div></section>`;
}
function showObservationSchedule(patientId) {
  const record = app.records().find(item => item.patient.id === patientId);
  if (!record || record.restricted || !canRecord() || fieldAccessLevel(user(), 'observationTimes') !== 'write') return;
  const plan = activeObservationPlan(record);
  // SIM17 5a: care-plan neuro observations keep their own interval; routine times do not change it.
  const neuro = (app.state.nursing?.entries || []).filter(item => item.kind === 'problem' && item.status === 'Active' && item.patientId === patientId).flatMap(item => item.interventions || []).find(item => item.id === 'neuro-obs');
  app.openDialog('Observation schedule', `<form id="pc-observation-times-form" class="stack" data-patient="${h(patientId)}">${app.patientIdentity(record.patient)}${plan?.frequency ? `<p class="small">${h(t('Current observation frequency'))}: <strong>${h(t(plan.frequency))}</strong>. ${h(t('Saving routine times replaces this frequency.'))}</p>` : ''}${neuro ? `<p class="small">${h(t('Neuro observations (GCS, pupils) follow the care plan: every {hours} h. Change them in Nursing care.', { hours: neuro.everyHours }))}</p>` : ''}${field('Fill times every', select('pc-observation-every', 'Fill times every', [['', '–'], ...[1, 2, 4, 6, 8, 12].map(hours => [hours, h(t('every {hours} h', { hours }))])], ''))}${caseDetailEditor('observationTimes', record.patient)}${errorBox()}</form>`, footer('pc-observation-times-form', 'Save routine times'), 'Nursing care');
}
// Treatment limitations: doctors and residents decide and change them; a second doctor confirms in their own session.
function directivesRow(patient, row, html) {
  const current = caseDetail(patient, 'directives'), mine = decidesLimits(user());
  const confirmed = current?.confirmedBy ? `<br><span class="small muted">${h(t('Confirmed by {name} at {time}', { name: current.confirmedBy, time: app.stamp(current.confirmedAt) }))}</span>` : '';
  const confirm = current && !current.confirmedBy && mine && current.decidedBy !== user()?.name ? `<br><button type="button" class="text-button" data-pc-confirm-limits>${h(t('Confirm as second doctor'))}</button>` : '';
  // The national declarations of intent as last answered by the health information system (Data exchange → Intention declarations query).
  const national = patient.declarations ? row('National declarations of intent', `${h(t('Organ donation: {value}', { value: t(patient.declarations.organDonation) }))} · ${h(t('Blood transfusion: {value}', { value: t(patient.declarations.bloodTransfusion === 'Consents' ? 'consents' : patient.declarations.bloodTransfusion) }))}<br><span class="small muted">${h(t('Source: {source}, {time}', { source: t(patient.declarations.source), time: app.stamp(patient.declarations.receivedAt) }))} · ${h(patient.declarations.messageId)}</span>`, null) : '';
  return row(caseDetails.directives.label, html + confirmed, mine ? 'directives' : null) + (confirm ? `<dd>${confirm}</dd>` : '') + national;
}
function columnInput(column, value, index) {
  const id = `pc-${column.key}-${index}`, label = h(t(column.label));
  if (column.type === 'naranjo') {
    const definition = findScore({}, 'naranjo'), result = value && calculateScore(definition, value);
    return `<details class="pc-naranjo" data-col="naranjo"><summary>${label}${result ? ` · ${h(result.display)} · ${h(t(result.band))}` : ` (${h(t('Optional'))})`}</summary><div data-naranjo-questions><p class="small muted">${h(t(definition.note))} <a href="${h(definition.reference)}" target="_blank" rel="noopener">${h(t('Reference'))}</a></p>${definition.items.map(item => `<label class="field">${h(t(item.label))}<span class="select-wrap"><select id="${id}-${item.id}" data-naranjo-item="${item.id}"><option value="">–</option>${item.options.map(([, option], choice) => `<option value="${choice}" ${value?.[item.id] === choice ? 'selected' : ''}>${h(t(option))}</option>`).join('')}</select></span></label>`).join('')}<output class="small" data-naranjo-result aria-live="polite">${result ? `Naranjo ${h(result.display)} · ${h(t(result.band))}` : ''}</output></div></details>`;
  }
  if (column.type === 'datetime') return `<div data-col="${column.key}" data-time="${id}">${app.timeField(id, column.label, value || getDemoNow())}</div>`;
  if (column.type === 'consilium') return `<label class="field">${label}<span class="select-wrap"><select data-searchable id="${id}" data-col="${column.key}" aria-label="${label}"><option value="">–</option>${(app.state.consilia || []).filter(item => item.patientId === app.state.patientId).map(item => `<option value="${h(item.id)}" ${item.id === value ? 'selected' : ''}>${h(item.id)} · ${app.stamp(item.at)} · ${h(item.question)}</option>`).join('')}</select></span></label>`;
  if (column.key === 'time' && column.options) return `<label class="field">${label}<input type="time" step="900" id="${id}" data-col="${column.key}" value="${h(value || '')}"/></label>`;
  if (column.options) return `<label class="field">${label}<span class="select-wrap"><select id="${id}" data-col="${column.key}" aria-label="${label}">${column.optional || (column.choose && !value) ? '<option value="">–</option>' : ''}${column.options.map(option => `<option value="${h(option)}" ${option === value ? 'selected' : ''}>${r(column.key === 'timing' && option !== 'Unknown' ? option + ' reaction' : option)}</option>`).join('')}</select></span></label>`;
  if (column.multi) return `<fieldset class="pc-multi" data-col="${column.key}" data-multi><legend>${label}</legend>${column.multi.map(option => `<label class="check-row"><input type="checkbox" value="${h(option)}" ${(value || []).includes(option) ? 'checked' : ''}/>${r(option)}</label>`).join('')}</fieldset>`;
  if (column.key === 'allergen') return `<label class="field">${label}<input id="${id}" data-col="${column.key}" data-suggestions="${id}-suggestions" maxlength="${column.max}" value="${h(value || '')}" placeholder="${h(t('e.g. {example}', { example: allergenSuggestions()[0] }))}"/><datalist id="${id}-suggestions">${allergenSuggestions().map(item => `<option value="${h(item)}"></option>`).join('')}</datalist></label>`;
  if (column.type === 'partialDate') return `<label class="field">${label}<input id="${id}" data-col="${column.key}" aria-label="${label}" maxlength="10" placeholder="${h(t('Year, month and year, or full date'))}" value="${h(value ? value.split('-').reverse().join('.') : '')}"/></label>`;
  return `<label class="field">${label}<input id="${id}" data-col="${column.key}" aria-label="${label}" ${column.type === 'date' ? 'type="date"' : `maxlength="${column.max}"`} value="${h(value ?? '')}"/></label>`;
}
// A new row's required start date (isolation "Since") defaults to today; a row with only that default is still blank.
const newRowDefault = column => column.type === 'date' && column.past && !column.optional ? tallinnDate(getDemoNow()) : undefined;
const rowEditor = (definition, row, index) => {
  const content = `<div class="field-grid">${definition.columns.map(column => columnInput(column, row ? row[column.key] : newRowDefault(column), index)).join('')}</div>${definition.single ? '' : `<button type="button" class="text-button" data-pc-remove-row>${h(t('Remove'))}</button>`}`;
  if (definition === caseDetails.allergyDetails) return `<details class="pc-row pc-allergy-row" name="allergy-record" ${!row || index === 0 ? 'open' : ''}><summary><strong>${h(row?.allergen || t('New allergy'))}</strong>${row?.reaction && row.reaction !== 'Unknown' ? ` · ${h(t(row.reaction))}` : ''}${row?.severity && row.severity !== 'Unknown' ? ` · ${h(t(row.severity))}` : ''}</summary>${content}</details>`;
  return `<fieldset class="pc-row" ${row ? '' : 'data-pc-new'}>${content}</fieldset>`;
};
export function caseDetailEditor(type, patient) {
  const definition = caseDetails[type], current = caseDetail(patient, type);
  if (definition.number) return `<div class="weight-input"><input id="pc-number" ${decimalInput} min="${definition.number.min}" max="${definition.number.max}" value="${h(decimalText(current))}" aria-label="${h(t(definition.label))}"/><span>${h(definition.number.unit)}</span></div><p class="small muted">${h(t('Leave empty to clear the value.'))}</p>`;
  if (definition.single) return `<label class="check-row"><input type="checkbox" id="pc-clear"/>${h(t('Nothing recorded'))}</label>${rowEditor(definition, current || { organDonor: 'Not recorded', resuscitation: 'Full resuscitation', decidedAt: getDemoNow(), decidedBy: user()?.name }, 0)}`;
  return `${type === 'allergyDetails' ? `<p class="small muted">${h(t('Record the drug or substance separately from the reaction. Leave unrecorded details unknown.'))}</p>` : ''}<div class="pc-rows" data-pc-rows="${type}">${(['isolation', 'belongings', 'contacts'].includes(type) && !current.length ? [null] : current).map((row, index) => rowEditor(definition, row, index)).join('')}</div><button type="button" class="text-button list-add" data-pc-add-row="${type}">${app.icon('plus')}${h(t(type === 'allergyDetails' ? 'Add allergy' : type === 'contacts' ? 'Add contact person' : 'Add entry'))}</button><p class="small muted">${h(t('Remove every entry to record that nothing applies.'))}</p>`;
}
function naranjoAnswers(element) {
  const answers = Object.fromEntries([...element.querySelectorAll('[data-naranjo-item]')].map(select => [select.dataset.naranjoItem, select.value === '' ? null : Number(select.value)]));
  return Object.values(answers).some(value => value !== null) ? answers : null;
}
function updateNaranjo(element) {
  const output = element.querySelector('[data-naranjo-result]'), answers = naranjoAnswers(element);
  if (!answers) { output.textContent = ''; return; }
  try { const result = calculateScore(findScore({}, 'naranjo'), answers); output.textContent = `Naranjo ${result.display} · ${t(result.band)}`; }
  catch { output.textContent = t('Answer every item of the score.'); }
}
function readRow(definition, fieldset) {
  return Object.fromEntries(definition.columns.map(column => {
    const element = fieldset.querySelector(`[data-col="${column.key}"]`);
    if (column.type === 'naranjo') return [column.key, naranjoAnswers(element)];
    if (column.multi) return [column.key, [...element.querySelectorAll('input:checked')].map(input => input.value)];
    if (column.type === 'datetime') return [column.key, app.readInputTime('#' + element.dataset.time)];
    // 2019, 05.2019 or 12.05.2019 (or ISO) become 2019, 2019-05 or 2019-05-12; anything else goes to the server check as typed.
    if (column.type === 'partialDate') { const text = element.value.trim(), month = text.match(/^(\d{1,2})[./](\d{4})$/); return [column.key, !text ? null : month ? `${month[2]}-${month[1].padStart(2, '0')}` : parseDateInput(text) || text]; }
    return [column.key, inputValue(element).trim() || null];
  }));
}
export function readCaseDetail(type, form) {
  const definition = caseDetails[type];
  if (definition.number) { const value = decimal(form.querySelector('#pc-number').value); return Number.isNaN(value) ? null : value; }
  if (definition.single) return form.querySelector('#pc-clear').checked ? null : readRow(definition, form.querySelector('.pc-row'));
  // Rows left completely empty are dropped instead of refused.
  return [...form.querySelectorAll('.pc-row')].map(fieldset => [readRow(definition, fieldset), fieldset.hasAttribute('data-pc-new')])
    .filter(([row, added]) => definition.columns.some(column => (type === 'observationTimes' || !column.options) && row[column.key] !== null && !(added && row[column.key] === newRowDefault(column)) && (!Array.isArray(row[column.key]) || row[column.key].length))).map(([row]) => row);
}
export const caseDetailLabels = Object.fromEntries(caseDetailTypes.map(type => [type, caseDetails[type].label]));
// Coded allergen suggestions (ATC) for the allergy editor; free text stays possible.
export const allergenSuggestions = () => allergenCatalogue.map(([code, name]) => `${recordText(name)} (ATC ${code})`);

// ---- Chart: case actions, prior cases from the legacy archive ----
export function caseActions() {
  const record = app.record();
  if (!record || app.state.role !== 'clinician') return '';
  const encounter = activeEncounter(record), form = encounter && caseForm(encounter.type);
  const formButton = form && documentAccessLevel(user(), form.id) === 'write' && !record.notes.some(note => note.kind === form.id && note.encounterId === encounter.id) ? addButton(recordText(form.label), `data-pc-form="${h(form.id)}"`) : '';
  // SIM13 3R1/3K3: the stroke pathway starts from the chart where the acute event is handled (also under Specialty records).
  const stroke = encounter && ['Emergency', 'Inpatient'].includes(encounter.type) && canWriteSpecialty('stroke', user()) && !(record.specialties || []).some(item => item.kind === 'stroke' && item.status === 'Active') ? addButton('Stroke pathway', 'data-spc-new="stroke"') : '';
  return formButton + stroke;
}
// Records office reads the chart but records no scores or safety records.
export const caseTools = () => app.record() && app.state.role === 'clinician' && !releasesRecords(user()) ? `<button class="secondary-button" data-pc-scores>${h(t('Scores'))}</button><button class="secondary-button" data-pc-body>${h(t('Body diagram'))}</button><button class="secondary-button" data-spc-hub="screening">${h(t('Screening records'))}</button>${canRecord() ? `<button class="secondary-button" data-pc-task-new>${icon('plus')}${h(t('New task'))}</button>` : ''}${safetyTools()}` : '';
// Patient safety records start where staff look for an assessment, not only in Specialty records.
function safetyTools() {
  const record = app.record(), active = kind => (record.specialties || []).some(item => item.kind === kind && item.status === 'Active');
  const records = ['observation', 'restraint', 'safetyPlan', 'involuntary', 'childProtection'].filter(kind => canWriteSpecialty(kind, user()) && !active(kind))
    .map(kind => addButton(specialtyKinds[kind].title, `data-spc-new="${kind}"`));
  const belongings = allows(user(), 'editPatient') && fieldAccessLevel(user(), 'belongings') === 'write' ? `<button class="secondary-button" data-edit-detail="belongings">${icon('edit')}${h(t('Belongings'))}</button>` : '';
  const capacity = documentAccessLevel(user(), 'capacity') === 'write' ? addButton('Capacity assessment', 'data-new-note="capacity"') : '';
  return records.join('') + belongings + capacity;
}
export function priorCasesBlock() {
  const record = app.record(), cases = record?.legacyCases || [];
  if (!cases.length) return '';
  return `${sectionHeader('Legacy archive (demo)')}<div class="encounter-list">${cases.map(item => `<button class="encounter-item" data-pc-legacy="${h(item.id)}"><span class="encounter-heading"><strong>${r(item.label)}</strong><span>${h(item.id)}</span></span><span class="encounter-dates">${app.date(item.start, { year: 'numeric' })} · ${r(item.department)} · ${item.diagnoses.map(h).join(', ')}</span></button>`).join('')}</div>`;
}
function showLegacy(id) {
  const item = app.record().legacyCases.find(entry => entry.id === id);
  if (!item) return;
  app.openDialog(item.label, `<dl class="source-details"><dt>${h(t('Case number'))}</dt><dd>${h(item.id)}</dd><dt>${h(t('Source'))}</dt><dd>${h(t('Previous hospital information system (demo, read-only)'))}</dd><dt>${h(t('Period'))}</dt><dd>${app.stamp(item.start)} – ${app.stamp(item.end)}</dd><dt>${h(t('Department'))}</dt><dd>${r(item.department)}</dd><dt>${h(t('Diagnoses'))}</dt><dd>${item.diagnoses.map(code => `${h(code)} · ${h(icd10Name(code, getLanguage()))}`).join('<br>')}</dd><dt>${h(t('Summary'))}</dt><dd>${r(item.summary)}</dd></dl>`, undefined, 'Legacy archive (demo)');
}

// ---- Scores ----
// Different revisions can have different units, ranges or meanings. Keep comparisons within a revision.
const comparableScores = (record, scoreId, revision) => (record.scores || []).filter(item =>
  item.scoreId === scoreId && (item.revision || 0) === (revision || 0) && item.status !== 'Entered in error');
const latest = (record, definition) => comparableScores(record, definition.id, definition.revision).toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
const resultText = item => `${item.correction ? h(decimalText(item.correction.total)) : r(item.display)}${item.correction ? ` <span class="muted">(${h(t('calculated {value}', { value: item.display }))})</span>` : ''}${item.band && item.band !== item.display ? ' · ' + r(item.band) : ''}${item.notScored?.length ? ` <span class="muted">(${h(t('{count} not scored', { count: item.notScored.length }))})</span>` : ''}`;
function matchingScores(query) {
  const words = query.trim().toLocaleLowerCase(localeTag()).split(/\s+/).filter(Boolean);
  return enabledScores(config().scores).filter(item => words.every(word => `${item.short} ${recordText(item.label)} ${item.label} ${recordText(item.group)}`.toLocaleLowerCase(localeTag()).includes(word)));
}
export const assignableScores = query => canRecordScores() && app.chartPatientId() ? matchingScores(query) : [];
function scoreResults(query) {
  const record = app.record(), scores = matchingScores(query);
  const groups = Map.groupBy(scores, item => item.group);
  // The patient's assigned and recently recorded scores come first (e.g. CIWA-Ar, NEWS2, 4AT).
  const assigned = (app.state.tasks || []).filter(task => task.patientId === record.patient.id && task.kind === 'score' && task.status === 'open').map(task => task.scoreId);
  const recorded = (record.scores || []).filter(item => item.status !== 'Entered in error').toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at)).map(item => item.scoreId);
  const pinned = query.trim() ? [] : [...new Set([...assigned, ...recorded])].map(id => scores.find(item => item.id === id)).filter(Boolean).slice(0, 6);
  const list = items => `<div class="pc-score-list">${items.map(item => { const last = latest(record, item); return `<button type="button" class="encounter-item" data-pc-score="${h(item.id)}"><span class="encounter-heading"><strong>${r(item.short)}</strong><span>${last ? resultText(last) : ''}</span></span><span class="encounter-dates">${r(item.label)}${last ? ' · ' + app.stamp(last.at) : ''}</span></button>`; }).join('')}</div>`;
  return (pinned.length ? `<h3 class="eyebrow">${h(t('For this patient'))}</h3>${list(pinned)}` : '') + ([...groups].map(([group, items]) => `<h3 class="eyebrow">${r(group)}</h3>${list(items)}`).join('') || `<p class="empty">${h(t('No scores match.'))}</p>`);
}
export function showScores() {
  const record = app.record();
  const history = (record.scores || []).toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 30).map(item => `<button type="button" class="encounter-item" data-pc-result="${h(item.id)}"><span class="encounter-heading"><strong>${r(recordedScore(config().scores, item)?.short || item.label)} ${resultText(item)}</strong>${item.status === 'Entered in error' ? `<span>${h(t('Entered in error'))}</span>` : ''}</span><span class="encounter-dates">${app.stamp(item.at)} · ${h(item.by)}</span></button>`).join('');
  app.openDialog('Scores and scales', `<label class="field">${h(t('Find a score'))}<input type="search" id="pc-score-search" placeholder="${h(t('Name or abbreviation, for example GCS'))}" autocomplete="off"/></label><div id="pc-score-results" class="catalogue-results">${scoreResults('')}</div><h3>${h(t('Recorded for this patient'))}</h3><div class="encounter-list">${history || `<p class="empty">${h(t('No scores recorded.'))}</p>`}</div>`, undefined, 'Scores');
  app.dialog.querySelector('#pc-score-search').focus();
}
// Where a prefilled value came from (prefillSources in scores.js).
const sourceText = source => `${h(t(source.label))}${source.detail ? ' ' + r(source.detail) : ''}${source.time ? ' · ' + app.stamp(source.time) : ''}`;
function itemInput(item, value, signed) {
  const id = `pc-item-${item.id}`;
  if (item.options) {
    const showPoints = !signed && item.options.some(([points]) => points !== 0);
    return `<label class="field">${r(item.label)}<span class="select-wrap"><select id="${id}" data-pc-item="${h(item.id)}" aria-label="${r(item.label)}"><option value="">–</option>${item.options.map(([points, label], index) => `<option value="${index}" ${value === index ? 'selected' : ''}>${r(label)}${!showPoints ? '' : ` (${points})`}</option>`).join('')}</select></span></label>`;
  }
  if (item.points !== undefined) return `<label class="check-row"><input type="checkbox" id="${id}" data-pc-item="${h(item.id)}" ${value ? 'checked' : ''}/>${r(item.label)} <span class="muted">(${item.points > 0 ? '+' : ''}${item.points})</span></label>`;
  return `<label class="field">${r(item.label)}<span class="weight-input"><input ${decimalInput} id="${id}" data-pc-item="${h(item.id)}" min="${item.min}" max="${item.max}" value="${h(decimalText(value))}" aria-label="${r(item.label)}"/>${item.unit ? `<span>${h(item.unit)}</span>` : ''}</span></label>`;
}
function scoreValues(definition) {
  const quick = definition.quickTotal && decimal(app.dialog.querySelector('#pc-quick-total')?.value ?? '');
  if (definition.quickTotal && !Number.isNaN(quick) && app.dialog.querySelector('#pc-quick-total').value.trim()) return { total: quick };
  return Object.fromEntries(definition.items.map(item => {
    const input = app.dialog.querySelector(`[data-pc-item="${item.id}"]`);
    if (item.options) return [item.id, input.value === '' ? undefined : Number(input.value)];
    if (item.points !== undefined) return [item.id, input.checked];
    const number = decimal(input.value);
    return [item.id, Number.isNaN(number) ? undefined : number];
  }).filter(([, value]) => value !== undefined));
}
function updateScoreResult() {
  const form = app.dialog.querySelector('#pc-score-form');
  if (!form) return;
  const definition = findScore(config().scores, form.dataset.score), box = app.dialog.querySelector('#pc-score-result');
  if ((definition.revision || 0) !== Number(form.dataset.revision)) {
    box.textContent = t('This score changed. Reopen it and check the answers.');
    return;
  }
  const followUp = asqFollowUp(definition, scoreValues(definition));
  if (followUp) {
    const acute = form.querySelector('[data-pc-item="acute"]');
    acute.querySelector('option[value="0"]').disabled = followUp === 'required';
    if (followUp === 'required' && acute.value === '0') acute.value = '';
    if (followUp === 'optional' && !acute.value) acute.value = '0';
  }
  try { const result = calculateScore(definition, scoreValues(definition)); box.innerHTML = `<strong>${h(t('Result'))}: ${r(result.display)}</strong>${result.notScored ? ` <span class="muted">(${h(t('{count} not scored', { count: result.notScored.length }))})</span>` : ''}${result.band && result.band !== result.display ? ` · <span class="badge ${h(result.tone || 'neutral')}">${r(result.band)}</span>` : ''}${scoreAdvice(definition.id, result.band) ? `<br><strong>${h(t(scoreAdvice(definition.id, result.band)))}</strong>` : ''}`; }
  catch {
    const partial = partialScore(definition, scoreValues(definition));
    box.textContent = partial?.answered ? t('Points so far: {sum} ({answered} of {count} items answered). Answer every item to see the result.', partial) : t('Answer every item to see the result.');
  }
  box.insertAdjacentHTML('beforeend', itemAdviceHtml(definition.id, scoreValues(definition)));
  app.dialog.querySelector('#pc-correction-fields').hidden = !app.dialog.querySelector('#pc-correct').checked;
}
// Show actionable assignments at the point of documentation, including the nursing plan.
// Never offer to record a current assessment against a historical visit.
export function dueAssessmentActions(record) {
  const active = activeEncounter(record);
  if (!canRecordScores() || !active || active.id !== encounterOf(record)) return '';
  const now = Date.parse(getDemoNow());
  const due = nextOccurrences((app.state.tasks || []).filter(task => task.patientId === record.patient.id
    && task.kind === 'score' && task.assignedTo === user()?.id && task.status === 'open' && Date.parse(task.dueAt) <= now + 60000));
  if (!due.length) return '';
  return `<div class="row wrap pc-assessments">${due.map(task => {
    const score = findScore(config().scores, task.scoreId);
    if (!score || config().scores.disabled?.includes(task.scoreId)) return '';
    return `<button class="secondary-button" data-pc-score-task="${h(task.id)}" title="${h(task.label)}">${h(t('Record assessment'))} · ${r(score.short)} · ${app.stamp(task.dueAt)}</button>`;
  }).join('')}</div>`;
}
function myAssessments(patientId, scoreId) {
  return (app.state.tasks || []).filter(task => task.patientId === patientId && task.kind === 'score'
    && task.scoreId === scoreId && task.status === 'open' && task.assignedTo === user()?.id)
    .toSorted((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
}
function assessmentLink(record, id, taskId) {
  if (!canRecordScores() || (!taskId && activeEncounter(record)?.id !== encounterOf(record))) return '';
  const tasks = myAssessments(record.patient.id, id);
  const first = taskId ? tasks.find(task => task.id === taskId) : tasks[0];
  if (!first) return '';
  const due = Date.parse(first.dueAt) - Date.parse(getDemoNow());
  if (due > 60000) return `<p class="small muted">${h(t('Next assessment due {time}', { time: app.stamp(first.dueAt) }))}</p>`;
  const label = h(t('Complete assessment due {time}', { time: app.stamp(first.dueAt) })) + ' · ' + h(first.label);
  if (taskId) return `<p class="small">${label}</p>`;
  // Offer older outstanding work explicitly. Avoid assigning a new result to a previous shift by default.
  return `<label class="check-row"><input type="checkbox" id="pc-link-assessment" value="${h(first.id)}" ${due > -3600000 ? 'checked' : ''}>${label}</label>`;
}
export function showScore(id, taskId = '') {
  // The nursing entries let Braden and Morse prefill from the nursing history and lines in place.
  const record = { ...app.record(), nursing: (app.state.nursing?.entries || []).filter(item => item.patientId === app.record().patient.id) }, definition = findScore(config().scores, id);
  if (!definition) return;
  const last = latest(record, definition), values = prefillScore(definition, record.patient, record), sources = prefillSources(definition, record.patient, record);
  const previous = last ? `<p class="pc-previous">${h(t('Previous'))}: <strong>${resultText(last)}</strong> · ${app.stamp(last.at)} · ${h(last.by)}</p>` : `<p class="small muted">${h(t('No earlier result for this patient.'))}</p>`;
  app.openDialog(definition.label, `<form id="pc-score-form" class="note-form" data-score="${h(definition.id)}" data-revision="${definition.revision || 0}" data-task="${h(taskId)}">${app.patientIdentity(record.patient)}${assessmentLink(record, id, taskId)}${previous}${definition.reference ? `<p class="small"><a href="${h(definition.reference)}" target="_blank" rel="noopener">${h(t('Source criteria'))}</a></p>` : ''}${definition.note ? `<p class="small muted">${r(definition.note)}</p>` : ''}${Object.keys(values).length ? `<p class="small muted">${h(t('Prefilled from the patient record; check each value.'))}</p>` : ''}<div class="pc-score-items">${definition.items.map(item => itemInput(item, values[item.id], definition.signed) + (sources[item.id] ? `<small class="muted pc-source">${h(t('Source'))}: ${sourceText(sources[item.id])}</small>` : '')).join('')}</div>${definition.partial ? `<button type="button" class="text-button" data-pc-unanswered-zero>${h(t('Mark unanswered 0'))}</button>` : ''}${definition.quickTotal ? `<label class="field">${h(t('Total only (e.g. from a paper form); a total entered here replaces the items above'))}<input ${decimalInput} id="pc-quick-total" autocomplete="off"/></label>` : ''}${canRecordScores() ? app.timeField('pc-score-time', 'Time assessed', getDemoNow()) : ''}<div id="pc-score-result" class="pc-score-result" aria-live="polite"></div><label class="check-row"><input type="checkbox" id="pc-correct"/>${h(t('Correct the calculated result'))}</label><div id="pc-correction-fields" class="field-grid" hidden><label class="field">${h(t('Corrected result'))}<input ${decimalInput} id="pc-correction"/></label><label class="field">${h(t('Reason for correction'))}<input id="pc-correction-reason" maxlength="200"/></label></div>${errorBox('pc-score-error')}</form>`,
    `<button class="secondary-button" data-pc-scores>${h(t('All scores'))}</button>${!taskId && canRecordScores() ? addButton('Assign assessment', `data-pc-task-new data-pc-task-score="${h(id)}"`) : ''}${canRecordScores() ? `<button type="submit" form="pc-score-form" class="primary-button">${h(t('Save to chart'))}</button>` : ''}`, 'Scores');
  updateScoreResult();
}
function saveScore(form) {
  const record = app.record(), definition = findScore(config().scores, form.dataset.score);
  if ((definition.revision || 0) !== Number(form.dataset.revision)) return showError('This score changed. Reopen it and check the answers.', 'pc-score-error');
  const values = scoreValues(definition);
  try { calculateScore(definition, values); } catch (error) { return showError(error.message, 'pc-score-error'); }
  const correcting = app.dialog.querySelector('#pc-correct').checked, total = decimal(app.dialog.querySelector('#pc-correction').value);
  if (correcting && (Number.isNaN(total) || !app.dialog.querySelector('#pc-correction-reason').value.trim())) return showError('Enter the corrected result and the reason.', 'pc-score-error');
  const encounterId = encounterOf(record);
  if (!encounterId) return showError('Choose an encounter belonging to this patient.', 'pc-score-error');
  const taskId = form.dataset.task || form.querySelector('#pc-link-assessment:checked')?.value;
  app.saveChange('scores', { patientId: record.patient.id, encounterId, scoreId: definition.id, revision: Number(form.dataset.revision), values, time: app.readInputTime('#pc-score-time'), ...(taskId ? { taskId } : {}), correction: correcting ? { total, reason: app.dialog.querySelector('#pc-correction-reason').value } : null }, 'Score saved to the chart.', { errorId: 'pc-score-error',
    // SIM13 4F12: show the saved result with its trend instead of only a toast.
    afterSave: () => { const saved = (app.record()?.scores || []).filter(item => item.scoreId === definition.id && item.byId === user()?.id).toSorted((a, b) => Date.parse(a.recordedAt || a.at) - Date.parse(b.recordedAt || b.at)).at(-1); if (saved) showResult(saved.id); } });
}
function scoreTrend(record, scoreId, revision) {
  const values = comparableScores(record, scoreId, revision).toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (!values.length) return '';
  const plotted = values.filter(item => scoreId !== 'camicu' || item.total !== -1), totals = plotted.map(item => item.correction?.total ?? item.total);
  const low = Math.min(0, ...totals), high = Math.max(1, ...totals), start = Date.parse(values[0].at), end = Date.parse(values.at(-1).at);
  const x = item => 30 + (Date.parse(item.at) - start) / Math.max(1, end - start) * 580, y = item => 95 - ((item.correction?.total ?? item.total) - low) / (high - low) * 80;
  const plot = `<svg class="or-chart pc-score-trend" viewBox="0 0 640 125" role="img" aria-label="${h(t('Score trend'))}"><text x="5" y="18">${h(high)}</text><text x="5" y="98">${h(low)}</text><polyline fill="none" stroke="var(--chart-sky)" stroke-width="2" points="${plotted.map(item => `${x(item)},${y(item)}`).join(' ')}"/>${plotted.map(item => `<circle cx="${x(item)}" cy="${y(item)}" r="3" fill="var(--chart-sky)"><title>${app.stamp(item.at)} · ${h(item.display)} · ${h(item.by)}</title></circle>`).join('')}<text x="30" y="120">${app.stamp(values[0].at)}</text></svg>`;
  return `<h3>${h(t('Score trend'))}</h3>${plot}<div class="table-scroll"><table><thead><tr>${['Time', 'Result', 'Recorded by'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${values.map(item => `<tr><td>${app.stamp(item.at)}</td><td>${resultText(item)}</td><td>${h(item.by)}</td></tr>`).join('')}</tbody></table></div>`;
}
export function scoreEventLabel(event) {
  const item = (app.record().scores || []).find(score => score.id === event.scoreId);
  if (!item) return r(event.label);
  const title = recordedScore(config().scores, item)?.short || item.label;
  const display = item.correction ? h(decimalText(item.correction.total)) : r(item.display);
  return r(title) + (item.scoreId === 'camicu' ? ' · ' : ' ') + display;
}
const itemAdviceHtml = (scoreId, values) => scoreItemAdvice(scoreId, values).map(text => `<br><span class="badge red">${h(t(text))}</span>`).join('');
function showResult(id) {
  const record = app.record();
  const item = (record.scores || []).find(entry => entry.id === id);
  if (!item) return;
  const definition = recordedScore(config().scores, item);
  const answers = definition ? definition.items.map(entry => { const value = item.values[entry.id]; return `<dt>${r(entry.label)}</dt><dd>${item.notScored?.includes(entry.id) ? h(t('Not scored')) : entry.options ? r(entry.options[value]?.[1] ?? '–') : entry.points !== undefined ? h(t(value ? 'Yes' : 'No')) : h(value == null ? '–' : `${decimalText(value)}${entry.unit ? ' ' + entry.unit : ''}`)}</dd>`; }).join('') : '';
  const own = item.byId === user()?.id && item.status !== 'Entered in error';
  const linked = own && app.state.tasks?.find(task => task.kind === 'score' && task.status === 'done' && task.resultId === item.id);
  const next = own && myAssessments(record.patient.id, item.scoreId)[0];
  const followUp = [linked && t('Assessment completed for {time}', { time: app.stamp(linked.dueAt) }), next && t('Next assessment due {time}', { time: app.stamp(next.dueAt) })].filter(Boolean).join(' · ');
  app.openDialog(item.label, `${followUp ? `<p class="small" role="status">${h(followUp)}</p>` : ''}<p class="pc-previous"><strong>${resultText(item)}</strong> · ${app.stamp(item.at)} · ${h(item.by)}${item.status === 'Entered in error' ? ' · ' + h(t('Entered in error')) : itemAdviceHtml(item.scoreId, item.values)}</p>${item.correction ? `<p class="small">${h(t('Corrected by the user: {reason}', { reason: item.correction.reason }))}</p>` : ''}<dl class="source-details">${answers}</dl>${scoreTrend(record, item.scoreId, item.revision)}${own ? `<form id="pc-result-error" class="note-form" data-id="${h(item.id)}"><label class="field">${h(t('Reason for marking as entered in error'))}<input id="pc-error-reason" maxlength="200" required/></label>${errorBox('pc-result-message')}</form>` : ''}`,
    `${!item.noteId && item.status !== 'Entered in error' && canRecordScores() ? `<button class="secondary-button" data-score-note="${h(item.id)}">${h(t('Add result to diary'))}</button>` : ''}<button class="secondary-button" data-pc-scores>${h(t('All scores'))}</button>${own ? `<button type="submit" form="pc-result-error" class="secondary-button">${h(t('Mark as entered in error'))}</button>` : ''}`, 'Scores');
}

// Assignment uses the same work items, filters and batch completion as the existing clinical worklist.
export function taskDialog(task = null, defaults = {}) {
  const people = (app.state.demoUsers || staff).filter(person => canAssignPatientTask(person) && (task?.kind !== 'score' || canRecordAssessment(person)));
  const targets = people.filter(person => !task || person.id !== task.assignedTo && (task.kind !== 'nursing' || person.role === 'nurse') && (task.kind !== 'review' || ['doctor', 'resident'].includes(person.role)) && (task.kind !== 'physiotherapy' || person.role === 'physiotherapist'));
  const nurses = targets.filter(person => person.role === 'nurse'), nurse = defaultNurse(nurses, app.records().find(record => record.patient.id === (defaults.patientId || app.chartPatientId())), app.careContext()) || nurses[0];
  const who = staffPicker('pc-task-assignee', 'Assigned to', targets, (task ? targets[0]?.id : defaults.assignedTo || (user().role === 'doctor' ? nurse?.id : user().id)) || targets[0]?.id, { required: true, excludedIds: defaults.scoreId ? targets.filter(person => !canRecordAssessment(person)).map(person => person.id) : [] });
  if (task) return app.openDialog('Hand over task', `<form id="pc-task-assign-form" data-id="${h(task.id)}" class="stack">${app.patientIdentity(app.records().find(record => record.patient.id === task.patientId)?.patient)}<p>${h(task.label)} · ${app.stamp(task.dueAt)}</p>${who}${field('Reason', '<input id="pc-task-reason" maxlength="200" required/>')}${errorBox()}</form>`, footer('pc-task-assign-form', 'Hand over'), 'Tasks');
  const scores = enabledScores(config().scores);
  const assessment = scores.find(score => score.id === defaults.scoreId);
  app.openDialog('Assign patient task', `<form id="pc-task-create-form" class="stack" data-source="${h(JSON.stringify(defaults.source || null))}">${patientPicker('pc-task-patient', 'Patient', app.records().filter(record => !record.restricted), defaults.patientId || app.chartPatientId())}${who}${field('Task', `<input id="pc-task-label" maxlength="120" value="${h(defaults.label || (assessment && recordText(assessment.short)) || '')}" required/>`)}${field('Task details', `<textarea id="pc-task-body" rows="3" maxlength="1000" placeholder="${h(t('Plan or condition, e.g. start apixaban if Saturday’s head CT shows no bleeding'))}">${h(defaults.body || '')}</textarea>`)}${app.timeField('pc-task-time', 'Due time', getDemoNow())}${field('Priority', select('pc-task-priority', 'Priority', ['High', 'Normal', 'Low'].map(value => [value, h(t(value))]), defaults.source ? 'High' : 'Normal'))}${field('Score assessment (optional)', searchableSelect('pc-task-score', 'Score assessment (optional)', [['', h(t('None'))], ...scores.map(score => [score.id, h(recordText(score.short))])], assessment?.id || ''))}<div class="field-grid">${field('Occurrences', `<input id="pc-task-count" type="number" min="1" max="${taskOccurrenceLimit(24)}" value="1" required/>`)}${field('Every', select('pc-task-every', 'Every', [1, 2, 4, 6, 8, 12, 24].map(hours => [hours, h(hours === 1 ? t('Every hour') : t('Every {hours} hours', { hours }))]), 24))}</div>${allows(user(), 'refer') && app.chartPatientId() ? `<p class="small muted">${h(t('A specialist opinion is asked as a consultation: it reaches the service and is answered with a consultation note.'))} <button type="button" class="text-button" data-action="new-referral">${h(t('Request consultation'))}</button></p>` : ''}${errorBox()}</form>`, footer('pc-task-create-form', 'Assign task'), 'Tasks');
}

// ---- Body diagram ----
const outline = `<ellipse cx="100" cy="28" rx="20" ry="24"/><rect x="90" y="50" width="20" height="24" rx="4"/><path d="M60 76 Q100 66 140 76 L142 150 Q140 200 136 238 L64 238 Q60 200 58 150 Z"/><path d="M58 78 Q44 82 40 100 L30 225 Q34 232 42 228 L56 120 Z"/><path d="M142 78 Q156 82 160 100 L170 225 Q166 232 158 228 L144 120 Z"/><path d="M64 238 L98 238 L96 360 Q94 372 84 372 L76 372 Q68 300 64 238 Z"/><path d="M136 238 L102 238 L104 360 Q106 372 116 372 L124 372 Q132 300 136 238 Z"/><path d="M76 372 L96 372 L98 392 L66 392 Z"/><path d="M104 372 L124 372 L134 392 L102 392 Z"/>`;
const bodyState = { view: 'Front', point: null, showRemoved: false };
function showBody() {
  const record = app.record(), marks = (record.bodyMarks || []).filter(item => bodyState.showRemoved || item.status === 'Active');
  const visible = marks.filter(item => item.view === bodyState.view), { point } = bodyState;
  const svg = `<svg class="pc-body" viewBox="0 0 200 400" role="${canRecordScores() ? 'button' : 'img'}" ${canRecordScores() ? 'tabindex="0" aria-describedby="pc-body-keyboard"' : ''} aria-label="${h(t('Body diagram, {view} view', { view: t(bodyState.view) }))}" data-pc-body-svg><g class="pc-outline">${outline}</g>${visible.map(item => `<g class="pc-mark ${item.status === 'Removed' ? 'removed' : ''}" data-pc-mark="${h(item.id)}"><circle cx="${item.x}" cy="${item.y}" r="6"/><text x="${item.x}" y="${item.y + 3}">${marks.indexOf(item) + 1}</text><title>${h(recordText(item.kind))} · ${h(recordText(item.region))}</title></g>`).join('')}${point && point.view === bodyState.view ? `<circle class="pc-new-point" cx="${point.x}" cy="${point.y}" r="6"/>` : ''}<text x="6" y="14" class="pc-side">${h(t(bodyState.view === 'Front' ? 'R' : 'L'))}</text><text x="186" y="14" class="pc-side">${h(t(bodyState.view === 'Front' ? 'L' : 'R'))}</text></svg>${canRecord() ? `<p id="pc-body-keyboard" class="small muted">${h(t('Keyboard: focus the diagram, press Enter to place a marker, then use arrow keys to position it.'))}</p>` : ''}`;
  const form = canRecordScores() ? `<form id="pc-body-form" class="note-form"><p class="small muted">${h(point ? t('Marker at {region}.', { region: recordText(point.region) }) : t('Click the body to place a marker.'))}</p><div class="field-grid"><label class="field">${h(t('Marker'))}<span class="select-wrap"><select id="pc-mark-kind">${markKinds.map(kind => `<option value="${h(kind)}">${r(kind)}</option>`).join('')}</select></span></label><label class="field">${h(t('Comment'))}<input id="pc-mark-comment" maxlength="300"/></label></div>${errorBox('pc-body-error')}</form>` : '';
  const woundHistory = mark => `<div class="small">${(mark.measurements || []).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).map(entry => `<p>${app.stamp(entry.time)} · ${h(decimalText(entry.lengthCm))} × ${h(decimalText(entry.widthCm))} × ${h(decimalText(entry.depthCm))} cm${[entry.category, entry.woundBed, entry.exudate].filter(Boolean).map(value => ' · ' + r(value)).join('')} · ${h(entry.by)}${entry.note ? ' · ' + h(entry.note) : ''}</p>`).join('')}${(app.state.interop?.attachments || []).filter(file => file.bodyMarkId === mark.id && file.status === 'Current').map(file => `<p><button class="text-button" data-ix-attachment="${h(file.id)}">${h(file.title)}</button> · ${app.stamp(file.createdAt)}</p>`).join('')}</div>`;
  const list = marks.map((item, index) => `<li class="${item.status === 'Removed' ? 'pc-removed' : ''}"><strong>${index + 1}. ${r(item.kind)}</strong> · ${r(item.region)} · ${r(item.view)}${item.comment ? ` · ${h(item.comment)}` : ''}<br><span class="small muted">${app.stamp(item.at)} · ${h(item.by)}${item.status === 'Removed' ? ` · ${h(t('Removed by {name}: {reason}', { name: item.removedBy, reason: item.removedReason }))}` : ''}</span>${woundHistory(item)}${item.status === 'Active' && canRecordScores() && ['Wound', 'Pressure ulcer'].includes(item.kind) ? `<button type="button" class="text-button" data-pc-wound="${h(item.id)}">${h(t('Measure wound'))}</button>` : ''}${item.status === 'Active' && canRecordScores() ? `<button type="button" class="text-button" data-ix-attach data-ix-body-mark="${h(item.id)}">${icon('plus')}${h(t(['Wound', 'Pressure ulcer'].includes(item.kind) ? 'Add wound photo' : 'Add photo'))}</button> <button type="button" class="text-button" data-pc-remove-mark="${h(item.id)}">${h(t('Remove'))}</button>` : ''}</li>`).join('');
  app.openDialog('Body diagram', `<div class="pc-body-layout"><div><div class="segmented" aria-label="${h(t('Body view'))}">${bodyViews.map(view => `<button type="button" data-pc-view="${view}" aria-pressed="${bodyState.view === view}">${h(t(view))}</button>`).join('')}</div>${svg}</div><div class="stack">${form}<label class="check-row"><input type="checkbox" id="pc-show-removed" ${bodyState.showRemoved ? 'checked' : ''}/>${h(t('Show removed markers'))}</label><ol class="pc-mark-list">${list || `<p class="empty">${h(t('No markers recorded.'))}</p>`}</ol></div></div>`,
    `${canRecordScores() ? `<button type="submit" form="pc-body-form" class="primary-button" ${point ? '' : 'disabled'}>${h(t('Add marker'))}</button>` : ''}`, 'Body diagram', showBody);
}
function placePoint(event) {
  const svg = event.target.closest('[data-pc-body-svg]'), box = svg.getBoundingClientRect();
  const x = Math.round((event.clientX - box.left) / box.width * 2000) / 10, y = Math.round((event.clientY - box.top) / box.height * 4000) / 10;
  bodyState.point = { view: bodyState.view, x, y, region: bodyRegion(bodyState.view, x, y) };
  redrawBody();
}
// Redraws the diagram (new point or view) keeping the chosen marker type and comment.
function redrawBody() {
  const kind = app.dialog.querySelector('#pc-mark-kind')?.value, comment = app.dialog.querySelector('#pc-mark-comment')?.value;
  showBody();
  if (kind) app.dialog.querySelector('#pc-mark-kind').value = kind;
  if (comment) app.dialog.querySelector('#pc-mark-comment').value = comment;
}
function saveMark() {
  const record = app.record(), { point } = bodyState, encounterId = encounterOf(record);
  if (!point) return showError('Click the body to place a marker.', 'pc-body-error');
  app.saveChange('body-marks', { patientId: record.patient.id, encounterId, view: point.view, x: point.x, y: point.y, kind: app.dialog.querySelector('#pc-mark-kind').value, comment: app.dialog.querySelector('#pc-mark-comment').value.trim() || null }, 'Marker added.', { errorId: 'pc-body-error', afterSave: () => { bodyState.point = null; showBody(); } });
}
function measureWound(id) {
  const mark = app.record().bodyMarks.find(item => item.id === id);
  const dimensions = ['lengthCm', 'widthCm', 'depthCm'].map((key, index) => field(['Length (cm)', 'Width (cm)', 'Depth (cm)'][index], `<input id="pc-wound-${key}" ${decimalInput} required/>`)).join('');
  app.openDialog('Wound assessment', `<form id="pc-wound-form" class="stack" data-id="${h(id)}">${app.patientIdentity()}<p>${r(mark.kind)} · ${r(mark.region)}</p><div class="field-grid">${dimensions}${mark.kind === 'Pressure ulcer' ? field('Category', select('pc-wound-category', 'Category', [['', t('Not recorded')], ...pressureCategories.map(item => [item, r(item)])], (mark.measurements || []).at(-1)?.category || '')) : ''}${field('Wound bed', select('pc-wound-bed', 'Wound bed', [['', t('Not recorded')], ...woundBeds.map(item => [item, r(item)])], ''))}${field('Exudate', select('pc-wound-exudate', 'Exudate', [['', t('Not recorded')], ...exudateLevels.map(item => [item, r(item)])], ''))}</div>${app.timeField('pc-wound-time', 'Time', getDemoNow())}${field('Note', '<input id="pc-wound-note" maxlength="500"/>')}${errorBox()}</form>`, footer('pc-wound-form', 'Save assessment'), 'Body diagram');
}
function removeMark(id) {
  const mark = app.record().bodyMarks.find(item => item.id === id);
  app.openDialog('Remove marker', `<form id="pc-remove-form" class="note-form" data-id="${h(id)}"><p>${r(mark.kind)} · ${r(mark.region)}</p><label class="field">${h(t('Reason'))}<input id="pc-remove-reason" maxlength="200" required/></label>${errorBox('pc-remove-error')}</form>`, `<button type="button" class="secondary-button" data-action="close-dialog">${h(t('Cancel'))}</button><button type="submit" form="pc-remove-form" class="primary-button">${h(t('Remove marker'))}</button>`, 'Body diagram');
  app.dialog.querySelector('#pc-remove-reason').focus();
}

// ---- Administration: overview fields and icons, critical diagnoses, scores ----
const checks = (name, items, selected) => `<div class="choice-list pc-choices">${items.map(([id, label]) => `<label><input type="checkbox" name="${name}" value="${h(id)}" ${selected.includes(id) ? 'checked' : ''}/><span>${h(label)}</span></label>`).join('')}</div>`;
export function caseSettings() {
  if (!user()?.admin) return '';
  const { overview, scores } = config();
  const overviewForm = `<form id="pc-overview-form" class="panel-body stack"><fieldset><legend>${h(t('Icons in the patient header'))}</legend>${checks('pc-icon', headerIcons.map(([id, label]) => [id, t(label)]), overview.icons)}</fieldset><fieldset><legend>${h(t('Fields in the patient header'))}</legend>${checks('pc-field', overviewFields.map(([id, label]) => [id, t(label)]), overview.fields)}</fieldset><fieldset><legend>${h(t('Units that count case duration in hours'))}</legend>${checks('pc-hours', hourUnitChoices().map(([id, label]) => [id, recordText(label)]), overview.hourUnits)}</fieldset><label class="field">${h(t('Critical diagnoses (ICD-10 codes, separated by commas)'))}<textarea id="pc-critical" rows="2">${h(overview.criticalCodes.join(', '))}</textarea></label>${errorBox('pc-overview-error')}<div class="row"><button type="submit" class="primary-button">${h(t('Save overview settings'))}</button></div></form>`;
  const published = scoreCatalogue(scores), drafts = scores.drafts || [];
  const scoreRows = [...published, ...drafts.filter(draft => !published.some(score => score.id === draft.id))].map(item => {
    const draft = drafts.find(entry => entry.id === item.id), onlyDraft = Boolean(item.definition);
    const score = onlyDraft ? draft.definition : item;
    const enabled = onlyDraft ? '' : `<input type="checkbox" name="pc-enabled" value="${h(item.id)}" ${scores.disabled.includes(item.id) ? '' : 'checked'}/>`;
    return `<tr><td><label class="check-row">${enabled}${r(score.short || score.label || 'Draft')}</label></td><td>${r(score.label || 'Draft')}
      ${draft ? `<div class="small"><span class="badge amber">${h(t('Draft'))}</span> ${h(draft.updatedBy)} · ${app.stamp(draft.updatedAt)}</div>` : ''}</td>
      <td>${r(score.group || 'Added by the hospital')}</td><td><div class="row"><button type="button" class="text-button" data-pc-edit-score="${h(item.id)}">${icon('edit')}${h(t(draft ? 'Edit draft' : 'Edit'))}</button>
      ${onlyDraft ? '' : `<button type="button" class="text-button" data-pc-edit-score="copy" data-copy="${h(item.id)}">${h(t('Duplicate'))}</button>`}</div></td></tr>`;
  }).join('');
  const scoreForm = `<form id="pc-scores-form"><div class="table-scroll"><table><thead><tr><th>${h(t('Enabled'))}</th><th>${h(t('Score'))}</th><th>${h(t('Group'))}</th><th></th></tr></thead><tbody>${scoreRows}</tbody></table></div>${errorBox('pc-scores-error')}<div class="panel-body row"><button type="submit" class="primary-button">${h(t('Save enabled scores'))}</button>${addButton('Add a score', 'data-pc-edit-score=""')}</div></form>`;
  const section = (title, body, description) => `<section class="panel"><div class="panel-header"><div><h2>${h(t(title))}</h2><p>${h(t(description))}</p></div></div>${body}</section>`;
  return section('Patient overview', overviewForm, 'What the patient header shows for every patient.') + section('Scores and scales', scoreForm, 'Save a draft and test it with sample data. Only published scores appear in the chart.');
}

// ---- Prescription-change notices for nurses ----
export function prescriptionNoticesBlock() {
  const { notices } = config();
  if (!user() || app.state.role !== 'clinician') return '';
  const toggle = `<label class="check-row"><input type="checkbox" data-pc-notices ${notices.enabled ? 'checked' : ''}/>${h(t('Notify me about prescription changes'))}</label>`;
  const items = notices.enabled ? prescriptionNotices(app.records(), user(), app.careContext(), notices.seenAt, undefined, notices.patients) : [];
  const list = notices.enabled ? `<div class="work-task-list">${items.map(item => `<article class="work-task"><div><strong>${r(item.label)}</strong><p><button class="source-link" data-patient="${h(item.patientId)}">${h(item.patientName)}</button> · ${app.stamp(item.time)}</p><p class="small muted">${r(item.detail || '')}</p></div></article>`).join('') || `<p class="empty">${h(t('No prescription changes since you last checked.'))}</p>`}</div>` : '';
  return `<section class="panel"><div class="panel-header spread"><div><h2>${h(t('Prescription changes'))}</h2><p>${h(notices.seenAt ? t('Since {time}', { time: app.stamp(notices.seenAt) }) : t('Last 24 hours'))}</p></div><div class="row wrap">${toggle}${items.length ? `<button class="secondary-button" data-pc-seen>${h(t('Mark as seen'))}</button>` : ''}</div></div>${list}</section>`;
}

// ---- Work items: filter, sort, priority and batch completion ----
const taskView = { kind: '', patient: '', ward: '', sort: 'due', selected: new Set() };
export function resetTaskFilters(ward = '') {
  Object.assign(taskView, { kind: '', patient: '', ward, sort: 'due' });
  taskView.selected.clear();
}
const priorityRank = { High: 0, Normal: 1, Low: 2 };
// The Ward filter narrows the nurse rounds on Tasks too.
export const taskWard = () => taskView.ward;
export function arrangeTasks(items) {
  const shown = items.filter(task => (!taskView.kind || task.kind === taskView.kind) && (!taskView.patient || task.patientId === taskView.patient) && (!taskView.ward || app.records().find(record => record.patient.id === task.patientId)?.patient.location.ward === taskView.ward));
  const name = task => app.records().find(item => item.patient.id === task.patientId)?.patient.name || '';
  return shown.toSorted((a, b) => taskView.sort === 'priority' ? priorityRank[a.priority || 'Normal'] - priorityRank[b.priority || 'Normal'] || Date.parse(a.dueAt) - Date.parse(b.dueAt) : taskView.sort === 'patient' ? name(a).localeCompare(name(b)) || Date.parse(a.dueAt) - Date.parse(b.dueAt) : Date.parse(a.dueAt) - Date.parse(b.dueAt));
}
const taskObserverOrder = task => observerOrderForTask(task, app.records().find(record => record.patient.id === task.patientId));
const selectedTasks = items => arrangeTasks(items).filter(task => task.assignedTo === user()?.id && !task.referralId && !task.specialtyObservationId && !taskObserverOrder(task) && task.kind !== 'score' && task.status === 'open' && taskView.selected.has(task.id));
export function taskToolbar(items) {
  const kinds = [...new Set(items.map(task => task.kind))], patients = [...new Set(items.map(task => task.patientId))];
  const select = (id, label, options, selected) => `<label class="field">${h(t(label))}<span class="select-wrap"><select data-pc-task="${id}" aria-label="${h(t(label))}">${options.map(([value, text]) => `<option value="${h(value)}" ${value === selected ? 'selected' : ''}>${h(text)}</option>`).join('')}</select></span></label>`;
  const selectable = selectedTasks(items);
  return `<div class="pc-task-tools row wrap">${canRecord() ? addButton('New task', 'data-pc-task-new') : ''}${select('ward', 'Ward', [...(app.state.taskScope === 'ward' ? [] : [['', t('All wards')]]), ...[...new Set([taskView.ward, ...app.records().map(record => record.patient.location.ward)].filter(Boolean))].map(ward => [ward, recordText(ward)])], taskView.ward)}${select('kind', 'Type', [['', t('All types')], ...kinds.map(kind => [kind, recordText(kind[0].toUpperCase() + kind.slice(1))])], taskView.kind)}${patientPicker('task-filter-patient', 'Patient', app.records().filter(record => patients.includes(record.patient.id)), taskView.patient, { blankLabel: 'All patients', attributes: 'data-pc-task="patient"' })}${select('sort', 'Sort by', [['due', t('Due time')], ['priority', t('Priority')], ['patient', t('Patient')]], taskView.sort)}<button class="secondary-button" data-pc-complete-selected ${selectable.length ? '' : 'disabled'}>${h(t('Complete selected ({count})', { count: selectable.length }))}</button></div>`;
}
const buttonForObservation = (label, attr, id) => `<button class="${attr === 'data-spc-entry' ? 'primary-button' : 'text-button'}" ${attr}="${h(id)}">${h(t(label))}</button>`;
export function taskControls(task) {
  if (task.referralId || task.status !== 'open') return '';
  const controls = html => `<div class="pc-task-controls">${html}</div>`;
  const observation = taskObserverOrder(task);
  if (task.specialtyObservationId || observation) {
    if (!observation) return '';
    const record = buttonForObservation('View observation order', 'data-spc-record', observation.id);
    const entry = observation.status === 'Active' && task.assignedTo === user()?.id
      ? buttonForObservation('Record observation', 'data-spc-entry', observation.id) : '';
    return controls(record + entry);
  }
  if (task.careTransitionId) return controls(`<button class="primary-button" data-care-transition="${h(task.careTransitionId)}">${h(t(task.pendingResultOrderId ? 'Review result' : 'Review handover'))}</button>`);
  // Only the assignee or the requester hands a task over (the server refuses others, e.g. a student on a colleague's task).
  const handover = [task.assignedTo, task.assignedById].includes(user()?.id) ? `<button class="text-button" data-pc-assign-task="${h(task.id)}">${h(t('Hand over'))}</button>` : '';
  if (task.kind === 'score') return controls(handover + `<button class="secondary-button" data-pc-score-task="${h(task.id)}"${Date.parse(task.dueAt) > Date.parse(getDemoNow()) + 60000 ? ' disabled' : ''}>${h(t('Record assessment'))}</button>`);
  const priority = task.priority || 'Normal';
  return controls(`${handover}${taskNeedsOutcome(task) ? '' : `<label class="check-row pc-task-select"><input type="checkbox" data-pc-select-task="${h(task.id)}" ${taskView.selected.has(task.id) ? 'checked' : ''} aria-label="${h(t('Select {task}', { task: recordText(task.label) }))}"/></label>`}<span class="select-wrap pc-priority"><select data-pc-priority="${h(task.id)}" aria-label="${h(t('Priority'))}">${['High', 'Normal', 'Low'].map(value => `<option value="${value}" ${value === priority ? 'selected' : ''}>${h(t(value))}</option>`).join('')}</select></span>`);
}

// ---- Keeping windows current, and links that open a patient view in a new window ----
// A changing server timestamp on its own should not redraw a clinician's workspace.
// r16 0e: the version tag changes every minute by itself; redrawing for it replaced the worklist row a user was clicking.
const workspaceContent = data => JSON.stringify({ ...data, workspaceTag: undefined, session: { accessVersion: data.session?.accessVersion, idleMinutes: data.session?.idleMinutes } });
export function invalidateWorkspace() { lastWorkspace = Symbol(); workspaceTag = undefined; }
export function noteWorkspace(data) { lastWorkspace = workspaceContent(data); workspaceTag = data.workspaceTag; }
export const workspaceUnchanged = data => workspaceContent(data) === lastWorkspace;
export function workspaceBusy() {
  const { state } = app;
  // Only unsaved typing holds the redraw back: a focused list filter, choice or empty field does not.
  const active = document.activeElement, typing = active?.tagName === 'TEXTAREA' || active?.isContentEditable || (active?.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(active.type) && active.value !== '');
  // An open menu or header popover would vanish under a redraw (N14, IC10).
  return document.documentElement.hasAttribute('data-staff-screen') || app.dialog.open || document.querySelector(':popover-open') || typing || document.visibilityState !== 'visible' || state.module === 'admin' || !state.backendReady;
}
async function poll() {
  if (workspaceBusy()) return;
  try {
    const before = lastWorkspace, view = app.root.querySelector('#workspace');
    const current = () => lastWorkspace === before && view?.isConnected && !workspaceBusy();
    const data = await app.api('workspace', undefined, 'GET', workspaceTag ? { 'X-EHR-Workspace-Version': workspaceTag } : {});
    if (data.unchanged) return;
    // F172: a change saved while this request was out (a completed task) already applied a newer workspace; this one is stale.
    if (!current() || workspaceContent(data) === lastWorkspace) return;
    await app.refreshWorkspace(data, current);
  } catch { /* The next poll tries again; saving still reports connection errors. */ }
}
const linkViews = ['chart', 'documentation', 'medications'];
export function openFromLocation() {
  const params = new URLSearchParams(location.hash.slice(1)), id = params.get('patient');
  if (!id) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (!app.records().some(item => item.patient.id === id)) return;
  const view = params.get('view');
  app.openChart(id, null, false, params.get('encounter'), false, null, () => {
    if (linkViews.includes(view) && (app.state.module !== 'care' || app.state.careView !== view)) {
      app.state.module = 'care'; app.state.careView = view; app.render();
    }
  });
}
function openWindow() {
  const view = linkViews.includes(app.state.careView) ? app.state.careView : 'chart';
  const params = new URLSearchParams({ patient: app.state.patientId, view, encounter: app.state.encounterId });
  window.open(`${location.pathname}#${params}`, '_blank', 'noopener');
}

// Opens a chart event created by this module.
export function openCaseEvent(event) {
  if (event.scoreId) return showResult(event.scoreId);
  if (event.bodyMarkId) { bodyState.view = app.record().bodyMarks.find(item => item.id === event.bodyMarkId)?.view || 'Front'; return showBody(); }
}

export function installPatientCase(context) {
  app = context;
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./patient-case.css', import.meta.url).href }));
  const click = event => {
    const observation = event.target.closest('[data-pc-observation-times]');
    if (observation) return showObservationSchedule(observation.dataset.pcObservationTimes);
    const target = event.target.closest('[data-pc-wound], [data-pc-task-new], [data-pc-assign-task], [data-pc-score-task], [data-pc-confirm-limits], [data-pc-scores], [data-pc-unanswered-zero], [data-score-note], [data-pc-score], [data-pc-result], [data-pc-body], [data-pc-view], [data-pc-remove-mark], [data-pc-legacy], [data-pc-form], [data-pc-ehif], [data-pc-window], [data-pc-add-row], [data-pc-remove-row], [data-pc-edit-score], [data-pc-seen], [data-pc-complete-selected], [data-pc-body-svg]');
    if (!target) return;
    const { dataset } = target;
    if (dataset.scoreNote) { const item = app.record().scores.find(row => row.id === dataset.scoreNote); return app.saveChange(`scores/${encodeURIComponent(item.id)}/note`, { expectedVersion: item.version }, 'Score added to diary.'); }
    if (dataset.pcScores !== undefined) return showScores();
    if (dataset.pcUnansweredZero !== undefined) {
      const definition = findScore(config().scores, app.dialog.querySelector('#pc-score-form').dataset.score);
      for (const item of definition.items.filter(item => item.options)) {
        const input = app.dialog.querySelector(`[data-pc-item="${item.id}"]`);
        if (!input.value) input.value = String(item.options.findIndex(([points]) => points === 0));
      }
      return updateScoreResult();
    }
    if (dataset.pcScore) return showScore(dataset.pcScore);
    if (dataset.pcResult) return showResult(dataset.pcResult);
    if (dataset.pcBody !== undefined) { bodyState.point = null; return showBody(); }
    if (dataset.pcView) { if (bodyState.view !== dataset.pcView) bodyState.point = null; bodyState.view = dataset.pcView; return redrawBody(); }
    if (dataset.pcRemoveMark) return removeMark(dataset.pcRemoveMark);
    if (dataset.pcLegacy) return showLegacy(dataset.pcLegacy);
    if (dataset.pcWound) return measureWound(dataset.pcWound);
    if (dataset.pcTaskNew !== undefined) return taskDialog(null, { scoreId: dataset.pcTaskScore, label: dataset.pcTaskLabel ? t(dataset.pcTaskLabel) : '', patientId: dataset.pcTaskPatient, assignedTo: dataset.pcTaskAssignee });
    if (dataset.pcAssignTask) return taskDialog(app.state.tasks.find(task => task.id === dataset.pcAssignTask));
    if (dataset.pcScoreTask) { const task = app.state.tasks.find(task => task.id === dataset.pcScoreTask); app.state.patientId = task.patientId; return showScore(task.scoreId, task.id); }
    if (dataset.pcForm) return app.showNoteComposer(dataset.pcForm);
    if (dataset.pcWindow !== undefined) return openWindow();
    if (dataset.pcConfirmLimits !== undefined) return app.saveChange(`patients/${encodeURIComponent(app.state.patientId)}/details/directives/confirm`, {}, 'Treatment limitation confirmed.', { errorId: 'detail-error', afterSave: () => app.showPatientDetails() });
    if (dataset.pcEhif !== undefined) return app.saveChange(`patients/${encodeURIComponent(app.state.patientId)}/insurance-query`, {}, 'EHIF insurance status received (demo).', { errorId: 'detail-error', afterSave: () => app.showPatientDetails() });
    if (dataset.pcAddRow) { const definition = caseDetails[dataset.pcAddRow], rows = app.dialog.querySelector(`[data-pc-rows="${dataset.pcAddRow}"]`); rows.insertAdjacentHTML('beforeend', rowEditor(definition, null, rows.children.length + Date.now())); if (dataset.pcAddRow === 'allergyDetails') rows.lastElementChild.open = true; return rows.lastElementChild.querySelector('input, select')?.focus(); }
    if (dataset.pcRemoveRow !== undefined) return target.closest('.pc-row').remove();
    if (dataset.pcEditScore !== undefined) return openScoreEditor(app, config().scores, dataset.copy ? '' : dataset.pcEditScore, dataset.copy, itemInput, scoreValues);
    if (dataset.pcSeen !== undefined) return quickSave('prescription-notices', dataset.pcSeen ? { patientId: dataset.pcSeen } : {}, 'Prescription changes marked as seen.');
    if (dataset.pcCompleteSelected !== undefined) {
      const items = selectedTasks(app.scopedTasks()).map(task => ({ id: task.id, expectedVersion: task.version }));
      return quickSave('tasks/complete', { items }, 'Selected tasks completed.', 'POST', () => taskView.selected.clear());
    }
    if (dataset.pcBodySvg !== undefined && canRecordScores()) placePoint(event);
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('input', event => {
    const input = event.target;
    if (input.matches('[data-col="allergen"][data-suggestions]')) {
      const update = matches => {
        const names = matches.map(([code, name]) => name + ' (ATC ' + code + ')').filter(name => name.length <= input.maxLength);
        document.getElementById(input.dataset.suggestions)?.replaceChildren(...[...new Set([...allergenSuggestions(), ...names])].map(name => new Option(name, name)));
      };
      cancelSearch(input);
      update([]);
      if (input.value.trim()) queueSearch(input, { kind: 'reference', system: 'atc', query: input.value }, ({ rows }) => update(rows));
    }
    // SIM16 1a: a typed total shows its result at once, not only after leaving the field.
    if (event.target.id === 'pc-quick-total') updateScoreResult();
    if (event.target.id === 'pc-score-search') {
      const results = app.dialog.querySelector('#pc-score-results');
      results.innerHTML = scoreResults(event.target.value);
      results.scrollTop = 0;
    }
  });
  app.dialog.addEventListener('keydown', event => {
    if (!event.target.matches?.('[data-pc-body-svg]') || !canRecordScores() || !['Enter', ' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const point = bodyState.point?.view === bodyState.view ? bodyState.point : { x: 100, y: 180 };
    const x = Math.max(0, Math.min(200, point.x + ({ ArrowLeft: -5, ArrowRight: 5 }[event.key] || 0)));
    const y = Math.max(0, Math.min(400, point.y + ({ ArrowUp: -5, ArrowDown: 5 }[event.key] || 0)));
    bodyState.point = { view: bodyState.view, x, y, region: bodyRegion(bodyState.view, x, y) };
    redrawBody();
    app.dialog.querySelector('[data-pc-body-svg]').focus({ preventScroll: true });
  });
  app.dialog.addEventListener('change', event => {
    const naranjo = event.target.closest('[data-col="naranjo"]');
    if (naranjo) updateNaranjo(naranjo);
    if (event.target.closest('#pc-score-form')) updateScoreResult();
    if (event.target.id === 'pc-show-removed') { bodyState.showRemoved = event.target.checked; redrawBody(); }
    // A frequency fills the routine times from 06:00 (observationTimesEvery); the times stay editable before saving.
    if (event.target.id === 'pc-observation-every' && event.target.value) app.dialog.querySelector('[data-pc-rows="observationTimes"]').innerHTML = observationTimesEvery(Number(event.target.value)).map((row, index) => rowEditor(caseDetails.observationTimes, row, index)).join('');
    if (event.target.id === 'pc-task-every') app.dialog.querySelector('#pc-task-count').max = taskOccurrenceLimit(Number(event.target.value));
    // Choosing a score names the task while the name is empty or still another score's name.
    if (event.target.id === 'pc-task-score') {
      const excluded = event.target.value ? (app.state.demoUsers || staff).filter(person => !canRecordAssessment(person)).map(person => person.id) : [];
      setStaffPickerExcluded(app.dialog, 'pc-task-assignee', excluded);
      if (excluded.includes(app.dialog.querySelector('#pc-task-assignee').value)) setStaffPickerValues(app.dialog, 'pc-task-assignee', []);
      const label = app.dialog.querySelector('#pc-task-label'), names = enabledScores(config().scores).map(score => recordText(score.short));
      if (event.target.value && (!label.value.trim() || names.includes(label.value))) label.value = recordText(findScore(config().scores, event.target.value).short);
    }
    // A structured form starts with its section headings while the text is still empty or unchanged.
    if (event.target.id === 'note-kind') {
      const body = app.dialog.querySelector('#note-body'), encounterId = app.dialog.querySelector('#note-encounter')?.value, record = app.record();
      const templates = documentationTypes.flatMap(type => [documentTemplate(type.id, t), noteTemplate(record, encounterId, type.id, t)]);
      if (!body.value.trim() || templates.includes(body.value)) body.value = noteTemplate(record, encounterId, event.target.value, t);
    }
  });
  app.root.addEventListener('change', event => {
    const { target } = event;
    if (target.dataset.pcTask) { taskView[target.dataset.pcTask] = target.value; app.render(); }
    if (target.dataset.pcSelectTask) { if (target.checked) taskView.selected.add(target.dataset.pcSelectTask); else taskView.selected.delete(target.dataset.pcSelectTask); app.render(); }
    if (target.dataset.pcPriority) { const task = app.state.tasks.find(item => item.id === target.dataset.pcPriority); quickSave(`tasks/${encodeURIComponent(task.id)}/priority`, { priority: target.value, expectedVersion: task.version }, 'Priority changed.', 'PUT'); }
    if (target.dataset.pcNotices !== undefined) quickSave('prescription-notices', { enabled: target.checked }, 'Notification settings saved.', 'PUT');
  });
  const submit = event => {
    const form = event.target;
    if (!/^pc-/.test(form.id || '')) return;
    event.preventDefault();
    const { overview, scores } = config();
    if (form.id === 'pc-observation-times-form') return app.saveChange(`patients/${encodeURIComponent(form.dataset.patient)}/details/observationTimes`, { value: readCaseDetail('observationTimes', form) }, 'Observation schedule saved.', { method: 'PUT', errorId: 'dialog-error' });
    if (form.id === 'pc-task-create-form') { const value = id => app.dialog.querySelector('#' + id).value; return app.saveChange('tasks', { patientId: value('pc-task-patient'), assignedTo: value('pc-task-assignee'), label: value('pc-task-label'), body: value('pc-task-body'), dueAt: app.readInputTime('#pc-task-time'), priority: value('pc-task-priority'), repeat: { count: Number(value('pc-task-count')), everyHours: Number(value('pc-task-every')) }, ...(form.dataset.source && JSON.parse(form.dataset.source) ? { source: JSON.parse(form.dataset.source) } : {}), ...(value('pc-task-score') ? { scoreId: value('pc-task-score') } : {}) }, 'Task assigned.', { errorId: 'dialog-error' }); }
    if (form.id === 'pc-task-assign-form') { const task = app.state.tasks.find(task => task.id === form.dataset.id); return app.saveChange(`tasks/${encodeURIComponent(task.id)}/assign`, { assignedTo: app.dialog.querySelector('#pc-task-assignee').value, reason: app.dialog.querySelector('#pc-task-reason').value, expectedVersion: task.version }, 'Task handed over.', { errorId: 'dialog-error' }); }
    if (form.id === 'pc-wound-form') { const mark = app.record().bodyMarks.find(item => item.id === form.dataset.id); return app.saveChange(`body-marks/${encodeURIComponent(mark.id)}/measurement`, { expectedVersion: mark.version, ...Object.fromEntries(['lengthCm', 'widthCm', 'depthCm'].map(key => [key, decimal(app.dialog.querySelector('#pc-wound-' + key).value)])), time: app.readInputTime('#pc-wound-time'), note: app.dialog.querySelector('#pc-wound-note').value, ...(app.dialog.querySelector('#pc-wound-category')?.value ? { category: app.dialog.querySelector('#pc-wound-category').value } : {}), ...Object.fromEntries([['woundBed', '#pc-wound-bed'], ['exudate', '#pc-wound-exudate']].map(([key, id]) => [key, app.dialog.querySelector(id).value]).filter(([, chosen]) => chosen)) }, 'Wound assessment saved.', { errorId: 'dialog-error', afterSave: showBody }); }
    if (form.id === 'pc-score-form') return saveScore(form);
    if (form.id === 'pc-body-form') return saveMark();
    if (form.id === 'pc-remove-form') {
      const mark = app.record().bodyMarks.find(item => item.id === form.dataset.id);
      return app.saveChange(`body-marks/${encodeURIComponent(mark.id)}/remove`, { expectedVersion: mark.version, reason: app.dialog.querySelector('#pc-remove-reason').value }, 'Marker removed.', { errorId: 'pc-remove-error', afterSave: showBody });
    }
    if (form.id === 'pc-result-error') {
      const item = app.record().scores.find(entry => entry.id === form.dataset.id);
      return app.saveChange(`scores/${encodeURIComponent(item.id)}/error`, { expectedVersion: item.version, reason: app.dialog.querySelector('#pc-error-reason').value }, 'Score marked as entered in error.', { errorId: 'pc-result-message' });
    }
    const selected = name => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map(input => input.value);
    if (form.id === 'pc-overview-form') {
      const criticalCodes = form.querySelector('#pc-critical').value.split(/[\s,;]+/).map(code => code.trim().toUpperCase()).filter(Boolean);
      const unknown = criticalCodes.filter(code => !findIcd10(code));
      if (unknown.length) return showRootError(form, 'pc-overview-error', t('Unknown ICD-10 codes: {codes}', { codes: unknown.join(', ') }));
      return saveSettings('admin/case-config', { icons: selected('pc-icon'), fields: selected('pc-field'), hourUnits: selected('pc-hours'), criticalCodes, expectedVersion: overview.version }, form, 'pc-overview-error');
    }
    if (form.id === 'pc-scores-form') {
      const enabled = selected('pc-enabled');
      return saveSettings('admin/score-config', { disabled: scoreCatalogue(scores).map(item => item.id).filter(id => !enabled.includes(id)), expectedVersion: scores.version }, form, 'pc-scores-error');
    }
  };
  // SIM13 4D1: a field that cannot be read (e.g. a mistyped due time) is named in the form instead of failing silently.
  const guarded = event => {
    try { submit(event); }
    catch (error) {
      let box = event.target.querySelector('.dialog-error');
      if (!box) { box = document.createElement('div'); box.className = 'dialog-error'; box.setAttribute('role', 'alert'); event.target.append(box); }
      box.textContent = error.message; box.hidden = false; box.scrollIntoView({ block: 'nearest' });
    }
  };
  app.root.addEventListener('submit', guarded);
  app.dialog.addEventListener('submit', guarded);
  setInterval(poll, 30000);
}
// Changes made outside a dialog report through the page's feedback line.
async function quickSave(path, body, message, method = 'POST', afterSave = null) {
  try { app.applyWorkspace(await app.api(path, body, method)); afterSave?.(); app.feedback(message); }
  catch (error) { app.feedback(error.message, true); }
  app.render();
}
function showRootError(form, id, message) { const box = form.querySelector('#' + id); box.textContent = message; box.hidden = false; }
async function saveSettings(path, body, form, errorId) {
  try { app.applyWorkspace(await app.api(path, body, 'PUT')); app.feedback('Settings saved.'); app.render(); }
  catch (error) { showRootError(form, errorId, t(error.message)); }
}
