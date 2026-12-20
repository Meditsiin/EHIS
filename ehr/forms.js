// Round 2 (r5), browser: the library of information and consent forms and patient leaflets. A form is signed on
// screen (finger, pen or mouse on a signature pad) or as a scanned paper copy, and printed through the print dialog.
import { t, recordText, getLanguage } from './i18n.js';
import { getDemoNow, hospitalStop } from './model.js';
import { listOf, fillTemplate, stayPlaceholders, isoDay } from './orders.js';
import { h, r, field, select, errorBox, showError, value, footer } from './views.js';

let app = null;
const state = () => app.state;
const formIdentity = () => app.patientIdentity() || `<div class="print-only">${app.patientIdentity(undefined, true)}</div>`;

export function showForms() {
  const patientId = state().patientId, forms = state().patientForms.filter(item => item.patientId === patientId).toReversed();
  const templates = state().orderConfig.forms;
  app.openDialog('Forms', `${formIdentity()}<div class="eyebrow">${h(t('Completed forms'))}</div>${forms.length ? `<ul class="form-list">${forms.map(item => `<li><button class="text-button" data-form-view="${h(item.id)}">${r(item.label)}</button> <span class="badge ${item.status === 'Signed' ? 'teal' : 'neutral'}">${r(item.status)}</span> <span class="small muted">${app.stamp(item.recordedAt)}${item.signer ? ' · ' + h(item.signer) : ''}</span></li>`).join('')}</ul>` : `<p class="small muted">${h(t('No forms for this patient yet.'))}</p>`}<div class="eyebrow">${h(t('Form library'))}</div><ul class="form-list">${templates.map(item => `<li><button class="text-button" data-form-new="${h(item.id)}">${r(item.label)}</button> <span class="badge neutral">${r(item.kind)}</span></li>`).join('')}</ul>`, undefined, 'Information and consent');
}
// The patient's next booked appointment fills a leaflet's {appointment} and {place}.
function nextAppointment(patientId) {
  const item = (state().outpatient?.appointments || []).filter(entry => entry.patientId === patientId && entry.status === 'Booked').toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
  return item ? { appointment: app.stamp(item.start), place: `${recordText(item.clinic)} · ${recordText(item.room)}` } : { appointment: '–', place: '–' };
}
// language: the patient's language for leaflets (texts with an Estonian translation come in Estonian; Russian has none yet).
function paragraphs(template, values, language = getLanguage()) {
  const patient = app.record().patient, local = value => recordText(value, language);
  return listOf(template.text).map(part => fillTemplate(local(part), { medications: app.record().homeMedications.filter(item => item.status === 'Taking' && !hospitalStop(app.record(), item)).map(item => `${local(item.name)} ${local(item.dose)} · ${local(item.route)} · ${local(item.frequency)}`).join('; '), ...stayPlaceholders(app.record(), language), patient: patient.name, code: patient.personalCode, date: app.date(getDemoNow(), { year: 'numeric' }), ...values }));
}
export function showNew(id) {
  const template = state().orderConfig.forms.find(item => item.id === id), values = nextAppointment(state().patientId), signed = template.signer !== 'Not signed';
  // SIM17: a parent or legal representative signs for a child, so the signer starts empty and the relation is required.
  const child = app.record().patient.age < 18;
  // SIM17 V1: a certificate names its addressee, which the print log records; the medical certificate also has a valid-until date.
  const medical = template.id === 'forms-medical-certificate';
  const certificate = !signed && template.kind === 'Information' ? `<div class="field-grid">${field('Addressee', `<input id="form-addressee" data-print-recipient maxlength="120" autocomplete="off" placeholder="${h(t('For example an airline, employer or school'))}"${medical ? ' required' : ''}/>`)}${medical ? field('Valid until', `<input id="form-valid-until" type="date" min="${isoDay(getDemoNow())}" required/>`) : ''}</div>` : '';
  // A leaflet or information form that nobody signs can be adapted for this patient before it is issued.
  const body = signed ? `<div class="form-text">${paragraphs(template, values).map(text => `<p>${h(text)}</p>`).join('')}</div>`
    : `<label class="field">${h(t('Text for this patient (editable)'))}<textarea id="form-text" aria-label="${h(t('Text for this patient (editable)'))}" rows="8" maxlength="4000">${h(paragraphs(template, values).join('\n'))}</textarea></label>`;
  const signing = signed ? `<div class="field-grid"><label class="field">${h(t('Signed by'))}<input id="form-signer" aria-label="${h(t('Signed by'))}" maxlength="80" value="${child ? '' : h(app.record().patient.name)}" required/></label>${template.signer === 'Patient or representative' ? `<label class="field">${h(t(child ? 'Relationship to patient' : 'Relationship (if not the patient)'))}<input id="form-relation" aria-label="${h(t(child ? 'Relationship to patient' : 'Relationship (if not the patient)'))}" maxlength="60" ${child ? `placeholder="${h(t('Parent'))}" required` : ''}/></label>` : ''}</div><div class="eyebrow">${h(t('Signature'))}</div><canvas id="form-signature" class="signature-pad" width="480" height="140" aria-label="${h(t('Sign here with a finger, pen or mouse'))}" role="img"></canvas><div class="row wrap"><button type="button" class="text-button" data-form-clear>${h(t('Clear signature'))}</button><label class="field">${h(t('Or attach the signed scanned copy'))}<input type="file" id="form-scan" accept="image/png,image/jpeg" aria-label="${h(t('Or attach the signed scanned copy'))}"/></label></div>` : '';
  app.openDialog(template.label, `<form id="form-fill" class="stack" data-template="${h(template.id)}" data-appointment="${h(values.appointment)}" data-place="${h(values.place)}">${formIdentity()}<div class="print-only"><span>${r(template.label)}</span><span>${app.stamp(getDemoNow())}</span></div>${certificate}${body}${!signed ? field('Patient language', select('form-language', 'Patient language', [['et', 'Eesti'], ['en', 'English'], ['ru', '\u0420\u0443\u0441\u0441\u043a\u0438\u0439']], getLanguage())) : ''}${template.id === 'forms-discharge-instructions' ? `<label class="check-row"><input id="form-reviewed" type="checkbox" required/>${h(t('Review the instructions and medication plan in the selected patient language.'))}</label>` : ''}${signing}${errorBox()}</form>`, footer('form-fill', signed ? 'Save signed form' : 'Issue leaflet', `<button class="secondary-button" data-print-dialog>${h(t('Print'))}</button>`), template.kind);
  const canvas = app.dialog.querySelector('#form-signature');
  if (canvas) signaturePad(canvas);
}
function signaturePad(canvas) {
  const context = canvas.getContext('2d');
  context.lineWidth = 2; context.lineCap = 'round'; context.strokeStyle = '#111';
  let drawing = false;
  const point = event => { const box = canvas.getBoundingClientRect(); return [(event.clientX - box.left) * canvas.width / box.width, (event.clientY - box.top) * canvas.height / box.height]; };
  canvas.addEventListener('pointerdown', event => { drawing = true; canvas.setPointerCapture(event.pointerId); context.beginPath(); context.moveTo(...point(event)); context.lineTo(...point(event)); context.stroke(); canvas.dataset.signed = 'true'; });
  canvas.addEventListener('pointermove', event => { if (!drawing) return; context.lineTo(...point(event)); context.stroke(); });
  canvas.addEventListener('pointerup', () => { drawing = false; });
}
// A scanned copy is reduced to a small JPEG so it fits the demo's request size.
async function scanImage(file) {
  const bitmap = await createImageBitmap(file), scale = Math.min(1, 700 / bitmap.width);
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.6, 0.4, 0.25]) { const data = canvas.toDataURL('image/jpeg', quality); if (data.length <= 48000) return data; }
  throw new Error('The scanned copy must be a small PNG or JPEG picture.');
}
async function save(form) {
  const canvas = app.dialog.querySelector('#form-signature'), file = app.dialog.querySelector('#form-scan')?.files?.[0];
  let scan = null;
  try { if (file) scan = await scanImage(file); } catch (error) { return showError(error.message); }
  const signature = canvas?.dataset.signed ? canvas.toDataURL('image/png') : null;
  if (canvas && !signature && !scan) return showError('Sign the form on screen or attach the signed scanned copy.');
  const text = app.dialog.querySelector('#form-text');
  app.saveChange('patient-forms', { patientId: state().patientId, templateId: form.dataset.template, ...(app.dialog.querySelector('#form-language') ? { language: value('form-language') } : {}), ...(app.dialog.querySelector('#form-reviewed') ? { reviewed: app.dialog.querySelector('#form-reviewed').checked } : {}), values: { appointment: form.dataset.appointment, place: form.dataset.place, ...(app.dialog.querySelector('#form-addressee') ? { addressee: value('form-addressee') } : {}), ...(app.dialog.querySelector('#form-valid-until') ? { validUntil: value('form-valid-until') } : {}) }, ...(text && text.value !== text.defaultValue ? { text: text.value } : {}), ...(canvas ? { signer: value('form-signer'), relation: value('form-relation') || null, signature, scan } : {}) }, canvas ? 'Form signed.' : 'Leaflet issued.', { errorId: 'dialog-error' });
}
function showSaved(id) {
  const item = state().patientForms.find(entry => entry.id === id);
  if (!item) return;
  const images = [item.signature ? `<img class="signature-image" src="${h(item.signature)}" alt="${h(t('Signature'))}"/>` : '', item.scan ? `<img class="scan-image" src="${h(item.scan)}" alt="${h(t('Signed scanned copy'))}"/>` : ''].join('');
  app.openDialog(item.label, `${formIdentity()}<div class="print-only"><span>${r(item.label)}</span><span>${app.stamp(item.recordedAt)}</span></div>${item.addressee ? `<input type="hidden" data-print-recipient value="${h(item.addressee)}"/>` : ''}<div class="form-text">${item.paragraphs.map(text => `<p>${r(text)}</p>`).join('')}${item.templateId === 'forms-discharge-instructions' ? (item.medicationPlan || []).map(med => `<p>${h(med.name)} ${h(med.dose)} · ${h(recordText(med.route, item.language))} · ${h(recordText(med.frequency, item.language))}</p>`).join('') : ''}</div><p class="small">${r(item.status)} · ${app.stamp(item.recordedAt)} · ${h(item.recordedBy)}${item.signer ? ` · ${h(t('Signed by'))}: ${h(item.signer)}${item.relation ? ` (${h(item.relation)})` : ''}` : ''}</p>${images}`, `<button class="primary-button" data-print-dialog>${h(t('Print'))}</button>`, item.kind);
}

export function installForms(context) {
  app = context;
  const click = event => {
    const target = event.target.closest('[data-form-new], [data-form-view], [data-form-clear]');
    if (!target) return;
    if (target.dataset.formNew) return showNew(target.dataset.formNew);
    if (target.dataset.formView) return showSaved(target.dataset.formView);
    const canvas = app.dialog.querySelector('#form-signature');
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    delete canvas.dataset.signed;
  };
  app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('submit', event => { if (event.target.id === 'form-fill') { event.preventDefault(); save(event.target); } });
  // Choosing the patient language rewrites the leaflet text in that language unless it was already adapted by hand.
  app.dialog.addEventListener('change', event => {
    const text = app.dialog.querySelector('#form-text'), form = app.dialog.querySelector('#form-fill');
    if (event.target.id !== 'form-language' || !text || text.value !== text.defaultValue) return;
    const template = state().orderConfig.forms.find(item => item.id === form.dataset.template);
    text.defaultValue = text.value = paragraphs(template, { appointment: form.dataset.appointment, place: form.dataset.place }, event.target.value).join('\n');
  });
}
