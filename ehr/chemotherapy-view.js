import { t } from './i18n.js';
import { getDemoNow, tallinnTimeToISO } from './model.js';
import { oncologySummary, infusionPaused, latestCycleLabs, reviewExpired } from './chemotherapy.js';
import { canTreat, parseRegimen, parseSupportive } from './infection-oncology.js';
import { staffPicker } from './staff-search.js';
import { canAdminister, staff } from './care-teams.js';
import { addButton, h, r, field, select, searchableSelect, input, panel, errorBox, footer, value, decimal, decimalInput, decimalText, richText } from './views.js';

let app;
export const installChemotherapy = context => { app = context; };
const rows = () => app.state.infectionOncology.rows;
const record = id => app.records().find(item => item.patient.id === id);
const n = (id, label, current = '') => field(label, input(id, label, typeof current === 'number' ? decimalText(current) : current, decimalInput));
const by = entry => `${h(entry.by)} · ${app.stamp(entry.at)}`;
export function courseFields(patientId) {
  const patient = record(patientId), visits = patient.encounters.filter(item => ['Active', 'Scheduled'].includes(item.status));
  const oncology = visits.filter(item => item.type === 'Outpatient' && /^Oncology(?: ·|$)/.test(item.location || ''));
  const choices = [['', h(t('No visit yet'))], ...visits.map(item => [item.id, `${r(item.label)} · ${r(item.location || item.type)} · ${h(app.date(item.start, { year: 'numeric' }))} · ${r(item.status)}`])];
  if (!visits.some(item => item.type === 'Outpatient' && item.status === 'Active')) choices.push(['new-oncology', h(t('Start oncology outpatient visit today'))]);
  return `${field('Treatment visit', searchableSelect('io-course-encounter', 'Treatment visit', choices, oncology.length === 1 ? oncology[0].id : ''))}${n('io-height', 'Height (cm)', patient.patient.heightCm || '')}${n('io-weight', 'Weight (kg)', patient.patient.weightKg || '')}<p class="small muted">${h(t('Supportive medicines are prescribed in the medication chart after planning the course.'))} ${h(t('Choose a treatment visit before prescribing. A future plan can remain unlinked.'))}</p>`;
}
export function readCourseFields() {
  const encounterId = value('io-course-encounter');
  return { encounterId: encounterId === 'new-oncology' ? null : encounterId || null, ...(encounterId === 'new-oncology' ? { startOutpatientVisit: true } : {}), heightCm: decimal(value('io-height')), weightKg: decimal(value('io-weight')) };
}
// The doses of the next open cycle, as soon as the scheme is chosen.
const dosesText = plan => (plan || []).map(drug => `${r(drug.label)} ${app.num(drug.dose)} mg · ${h(t('day'))} ${h(drug.days || '1')} · ${h(t(drug.route))}`).join('; ');
const day = date => app.date(date + 'T12:00:00Z', { year: 'numeric' });
// The scheme and supportive medicines from their structured parts, with route and frequency in the user's language.
const schemeText = course => { try { return parseRegimen(course.regimen).map(drug => `${r(drug.label)} ${drug.basis === 'AUC' ? `AUC ${app.num(drug.base)}` : `${app.num(drug.base)} ${h(drug.basis)}`} · ${h(t('day'))} ${h(drug.days)} · ${h(t(drug.route))}`).join('; ') || h(course.drugs); } catch { return h(course.regimen); } };
const supportiveText = text => parseSupportive(text).map(item => item.name ? `${r(item.name)} ${r(item.dose)} · ${h(t(item.route))} · ${h(t(item.frequency))}` : h(item.text)).join('; ');
export function courseContent(course) {
  const next = course.cycles.find(cycle => !['Given', 'Cancelled'].includes(cycle.status));
  const visit = record(course.patientId).encounters.find(item => item.id === course.encounterId);
  const visitText = visit ? `${r(visit.label)} · ${r(visit.location || visit.type)} · ${h(app.date(visit.start, { year: 'numeric' }))}` : h(t('Not linked to a visit'));
  const medicationActions = `<div class="row wrap">${canTreat(app.state.currentUser) ? addButton('New prescription', `data-io-prescribe="${h(course.id)}"`) : ''}<button class="secondary-button" data-io-medications="${h(course.patientId)}" data-io-medication-encounter="${h(course.encounterId || 'all')}">${h(t('View medications'))}</button></div>`;
  return `<article class="io-course"><p><strong>${r(course.label)}</strong> · ${schemeText(course)}${course.supportive ? ` · ${h(t('Recommended supportive medicines'))}: ${supportiveText(course.supportive)}` : ''} · ${h(t(course.status))}${course.hold ? `: ${h(course.hold.reason)}` : ''} · ${h(t('BSA'))} ${course.bsa ? app.num(course.bsa, 3) + ' m²' : h(t('Not calculated'))}</p><p class="small">${h(t('Treatment visit'))}: ${visitText}</p>${medicationActions}<div class="table-scroll"><table><thead><tr>${['Cycle', 'Day', 'Status', ''].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${course.cycles.map(cycle => `<tr><td>${cycle.number}</td><td>${day(cycle.date)}</td><td>${h(t(cycle.status === 'Planned' && (cycle.administrations || []).some(item => item.action === 'start') ? 'In progress' : cycle.status))} · ${cycle.dosePercent || 100}%${cycle.precheck ? ` · ${h(t(cycle.precheck.eligible ? 'Clinical review eligible' : 'Clinical review blocked'))}` : ''}${cycle.pharmacy ? ` · ${h(t('Pharmacy approved'))} · ${by(cycle.pharmacy)}` : cycle.precheck?.eligible && cycle.status === 'Planned' ? ` · ${h(t('Awaiting pharmacy approval'))}` : ''}</td><td><button class="text-button" data-io-chemo="${h(course.id)}|${cycle.number}">${h(t('Review and administer'))}</button></td></tr>`).join('')}</tbody></table></div>${next ? `<p class="small">${h(t('Calculated doses, cycle {number}', { number: next.number }))}: ${next.dosePlan ? dosesText(next.dosePlan) : h(t('after the eGFR is entered in the review'))}</p>` : ''}${(course.revisions || []).map(item => `<p class="small">${h(item.reason)} · ${day(item.from)} → ${day(item.date)} · ${item.dosePercent}% · ${by(item)}</p>`).join('')}${course.ended ? `<p class="small"><strong>${h(t('Treatment course ended'))}</strong> · ${h(course.ended.reason)} · ${by(course.ended)}</p>` : ''}</article>`;
}
export function prescribeCourse(id) {
  const course = rows().find(item => item.id === id);
  if (!course || !canTreat(app.state.currentUser)) return;
  const next = course.cycles.find(cycle => !['Given', 'Cancelled'].includes(cycle.status));
  const planned = next ? tallinnTimeToISO(next.date + 'T09:00') : getDemoNow();
  app.showPatientMedications(course.patientId, { encounterId: course.encounterId ?? null, startAt: Date.parse(planned) > Date.parse(getDemoNow()) ? planned : getDemoNow(), indication: course.label });
}
export function responsePanel(patientId) {
  const summary = oncologySummary(rows(), patientId, getDemoNow());
  return panel('Treatment response and cumulative doses', `<p>${h(t('Cumulative anthracycline dose'))}: ${app.num(summary.anthracyclineMgM2)} mg/m²${summary.anthracyclineMgM2 >= 300 ? ` · ${h(t('Cardiac monitoring review required'))}` : ''}</p>${summary.cumulative.map(item => `<p>${r(item.label)} · ${app.num(item.doseMg)} mg · ${app.num(item.mgM2)} mg/m²</p>`).join('')}${summary.history.map(item => `<p class="small">${h(t('Earlier anthracycline dose'))}: ${r(item.drug === 'epirubicin' ? 'Epirubicin' : 'Doxorubicin')} ${app.num(item.mgM2)} mg/m² · ${h(item.date)} · ${h(item.source)} · ${by(item)}</p>`).join('')}${summary.responses.map(item => `<article>${richText(item.assessment)}${richText(item.nextSteps)}<p class="small">${by(item)}</p></article>`).join('')}`, canTreat(app.state.currentUser) ? `<button class="secondary-button" data-io-response="${h(patientId)}">${h(t('Record treatment response'))}</button>${addButton('Add earlier anthracycline dose', `data-io-anthracycline="${h(patientId)}"`)}` : '');
}
export function chemoDialog(id, number) {
  const course = rows().find(item => item.id === id), cycle = course.cycles.find(item => item.number === Number(number)), review = cycle.precheck || {}, open = !['Given', 'Cancelled'].includes(cycle.status), user = app.state.currentUser;
  const form = (action, body, label) => `<form id="io-chemo-${action}" class="stack" data-id="${h(course.id)}" data-number="${cycle.number}">${body}<button class="secondary-button" type="submit">${h(t(label))}</button></form>`;
  const doses = `<div class="table-scroll"><table><thead><tr>${['Drug', 'Dose', 'Route', 'Barcode'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${(cycle.dosePlan || []).map(drug => `<tr><td>${r(drug.label)}</td><td>${app.num(drug.dose)} mg</td><td>${h(t(drug.route))}</td><td><code>${h(drug.barcode)}</code></td></tr>`).join('')}</tbody></table></div>`;
  const labs = latestCycleLabs(record(course.patientId)), latest = key => review.at ? review[key] : labs[key]?.value ?? '';
  const labNote = Object.values(labs).some(Boolean) ? `<p class="small muted">${h(t('Latest results'))}: ${[['neutrophils', 'Neutrophils'], ['platelets', 'Platelets'], ['egfr', 'eGFR']].filter(([key]) => labs[key]).map(([key, label]) => `${h(t(label))} ${app.num(labs[key].value)} · ${app.stamp(labs[key].time)}`).join(' · ')}</p>` : '';
  const paused = (cycle.dosePlan || []).filter(drug => infusionPaused(cycle, drug.id));
  const decide = open && canTreat(user) ? paused.map(drug => `<form id="io-chemo-continue" class="stack" data-id="${h(course.id)}" data-number="${cycle.number}" data-drug="${h(drug.id)}"><p class="or-warning">${h(t('Infusion paused after a reaction'))}: ${r(drug.label)}</p><button class="secondary-button" type="submit">${h(t('Continue the infusion'))}</button></form>`).join('') : '';
  const started = (cycle.administrations || []).some(item => item.action === 'start'), expired = review.eligible && !started && reviewExpired(cycle, getDemoNow());
  // Once an eligible review is signed and current, or a product has started, the review form is not offered again.
  const clinical = open && canTreat(user) && !started && (!review.eligible || expired) ? form('precheck', `${labNote}${n('ch-anc', 'Neutrophils (10⁹/L)', latest('neutrophils'))}${n('ch-platelets', 'Platelets (10⁹/L)', latest('platelets'))}${n('ch-egfr', 'eGFR', latest('egfr'))}${n('ch-percent', 'Dose percentage', cycle.dosePercent || 100)}${field('Toxicity and clinical decision', input('ch-toxicity', 'Toxicity and clinical decision', review.toxicity || '', 'maxlength="2000"'))}${field('Renal or platelet risk review', input('ch-risk', 'Renal or platelet risk review', review.riskReview || '', 'maxlength="1000"'))}`, 'Sign clinical review') : '';
  // SIM12 0P8: the pharmacist sends a recommendation (intervention) to the doctor from the chemotherapy screen too.
  const pharmacy = (open && user.role === 'pharmacist' && review.eligible ? form('pharmacy', field('Pharmacy note', input('ch-pharmacy-note', 'Pharmacy note', '')), 'Approve chemotherapy preparation') : '')
    + (user.role === 'pharmacist' ? `<button class="secondary-button" data-mc="pharmacist-review" data-patient-id="${h(course.patientId)}">${h(t('Pharmacist intervention'))}</button>` : '');
  const administration = open && user.role === 'nurse' ? form('administer', `${field('Prepared product', searchableSelect('ch-drug', 'Prepared product', (cycle.dosePlan || []).map(drug => [drug.id, r(drug.label)])))}${field('Event', select('ch-action', 'Event', [['start', h(t('Start infusion'))], ['stop', h(t('Stop infusion'))], ['reaction', h(t('Reaction'))]]))}${app.timeField('ch-time', 'Time', getDemoNow())}<p class="small muted">${h(t('Scan the wristband ({code}) and the product barcode to start a product. A reaction or stop of a running infusion needs no new scan.', { code: course.patientId }))}</p>${field('Wristband', input('ch-wristband', 'Wristband', ''))}${field('Product barcode', input('ch-barcode', 'Product barcode', ''))}${field('Reaction', input('ch-reaction', 'Reaction', ''))}${staffPicker('ch-second', 'Second checker (required to start a product)', (app.state.demoUsers?.length ? app.state.demoUsers : staff).filter(person => person.id !== user.id && canAdminister(person)), null)}${field('Second checker password', '<input id="ch-second-password" type="password" autocomplete="off"/>')}`, 'Record administration event') + `<button class="secondary-button" data-io-cycle="${h(id)}|${cycle.number}|Given">${h(t('Complete cycle'))}</button>` : '';
  const revise = open && canTreat(user) ? form('delay', `${field('New cycle date', `<input id="ch-date" type="date" value="${cycle.date}"/>`)}${n('ch-reduce', 'Dose percentage', cycle.dosePercent || 100)}${field('Reason', input('ch-reason', 'Reason', ''))}`, 'Delay and revise following cycles') + form('end', field('Reason for ending the course', input('ch-end-reason', 'Reason for ending the course', '', 'maxlength="500" required')), 'End the treatment course (cancel the cycles not started)') : '';
  // SIM12 3W2: holding pauses the whole course (no review, approval or start) until a doctor resumes it.
  const hold = open && canTreat(user) && course.status !== 'Stopped' ? course.hold ? form('resume', `<p class="or-warning">${h(t('Course on hold'))}: ${h(course.hold.reason)} · ${by(course.hold)}</p>`, 'Resume the treatment course') : form('hold', field('Reason for holding the course', input('ch-hold-reason', 'Reason for holding the course', '', 'maxlength="500" required')), 'Hold the treatment course') : '';
  app.openDialog('Review and administer', `<div class="stack">${app.patientIdentity(record(course.patientId).patient)}<p>${r(course.label)} · ${h(t('Cycle'))} ${cycle.number} · ${day(cycle.date)}</p><p class="small">${h(t('Demo preparation barcodes. Verify the signed plan before administering.'))}</p>${doses}${review.at ? `<p>${h(t(review.eligible ? 'Clinical review eligible' : 'Clinical review blocked'))} · ${by(review)} · ${h((review.issues || []).map(item => t(item)).join('; '))}</p>` : ''}${cycle.pharmacy ? `<p>${h(t('Pharmacy approved'))} · ${by(cycle.pharmacy)}${cycle.pharmacy.note ? `<br><span class="small">${h(t('Pharmacy note'))}: ${h(cycle.pharmacy.note)}</span>` : ''}</p>` : ''}${expired ? `<p class="or-warning">${h(t('The clinical review and pharmacist approval have expired (older than 24 hours). Repeat them before starting.'))}</p>` : ''}${(cycle.administrations || []).map(item => `<p>${[r(cycle.dosePlan?.find(drug => drug.id === item.drugId)?.label || item.drugId), h(t(item.action)), item.reaction && h(item.reaction), by(item)].filter(Boolean).join(' · ')}</p>`).join('')}${decide}${clinical}${pharmacy}${administration}${hold}${revise}${errorBox()}</div>`, '', 'Oncology');
}
export function responseDialog(patientId) {
  app.openDialog('Record treatment response', `<form id="io-response-form" class="stack" data-patient="${h(patientId)}">${app.patientIdentity(record(patientId).patient)}${field('Treatment response', input('io-response', 'Treatment response', '', 'maxlength="2000"'))}${field('Next steps', input('io-next', 'Next steps', '', 'maxlength="2000"'))}${errorBox()}</form>`, footer('io-response-form', 'Save'), 'Oncology');
}
export function anthracyclineDialog(patientId) {
  app.openDialog('Add earlier anthracycline dose', `<form id="io-anthracycline-form" class="stack" data-patient="${h(patientId)}">${app.patientIdentity(record(patientId).patient)}${field('Drug', select('io-anthra-drug', 'Drug', [['doxorubicin', 'Doxorubicin'], ['epirubicin', 'Epirubicin']]))}${n('io-anthra-dose', 'Cumulative dose (mg/m²)')}${field('Year or date', input('io-anthra-date', 'Year or date', '', 'maxlength="10" placeholder="2019"'))}${field('Source', input('io-anthra-source', 'Source', '', 'maxlength="300"'))}${errorBox()}</form>`, footer('io-anthracycline-form', 'Save'), 'Oncology');
}
export function submitChemotherapy(form) {
  if (form.id === 'io-anthracycline-form') return app.saveChange('oncology/anthracycline-history', { patientId: form.dataset.patient, drug: value('io-anthra-drug'), mgM2: decimal(value('io-anthra-dose')), date: value('io-anthra-date'), source: value('io-anthra-source') }, 'Earlier anthracycline dose saved.', { errorId: 'dialog-error' });
  if (form.id === 'io-response-form') return app.saveChange('oncology/responses', { patientId: form.dataset.patient, assessment: value('io-response'), nextSteps: value('io-next') }, 'Treatment response saved.', { errorId: 'dialog-error' });
  const course = rows().find(item => item.id === form.dataset.id), number = Number(form.dataset.number), action = form.id.slice(9);
  let body;
  if (action === 'precheck') body = { neutrophils: decimal(value('ch-anc')), platelets: decimal(value('ch-platelets')), egfr: decimal(value('ch-egfr')), dosePercent: decimal(value('ch-percent')), toxicity: value('ch-toxicity'), riskReview: value('ch-risk') };
  if (action === 'pharmacy') body = { note: value('ch-pharmacy-note') };
  if (action === 'administer') body = { drugId: value('ch-drug'), action: value('ch-action'), time: app.readInputTime('#ch-time', { useServerNow: true }), ...(value('ch-second') ? { secondCheckerId: value('ch-second'), secondPassword: value('ch-second-password') } : {}), wristband: value('ch-wristband'), barcode: value('ch-barcode'), reaction: value('ch-reaction') };
  if (action === 'continue') body = { drugId: form.dataset.drug, action: 'continue', wristband: '', barcode: '', reaction: '' };
  if (action === 'delay') body = { status: 'Delayed', date: value('ch-date'), dosePercent: decimal(value('ch-reduce')), reason: value('ch-reason') };
  // SIM12 4O1: a stopped treatment (progression, goals of care) cancels every cycle not started.
  if (action === 'end') body = { status: 'Cancelled', endCourse: true, reason: value('ch-end-reason') };
  if (action === 'hold') body = { holdCourse: true, reason: value('ch-hold-reason') };
  if (action === 'resume') body = { holdCourse: false };
  const courseWide = ['delay', 'end', 'hold', 'resume'].includes(action);
  return app.saveChange(`oncology/courses/${encodeURIComponent(course.id)}/${courseWide ? 'cycle' : action === 'continue' ? 'administer' : action}`, { ...body, number, expectedVersion: course.version }, ['administer', 'continue'].includes(action) ? 'Administration recorded.' : 'Treatment course updated.', { errorId: 'dialog-error', ...(courseWide ? {} : { afterSave: () => chemoDialog(course.id, number) }) });
}
