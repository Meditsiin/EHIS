// r3 Interoperability in the browser: the chart's Data exchange view (attachments, external systems, patient portal,
// interface messages, FHIR and CDA links) and Administration · Interfaces (connections, device mapping, rules, test console, log).
// `installInterop` receives the app's helpers once.
import { t, recordText, getLanguage } from './i18n.js';
import { openCamera } from './camera.js';
import { tests, vitalSigns, getDemoNow } from './model.js';
import { getStaffItems } from './staff.js';
import { workItemTestIds } from './lab-results.js';
import { icd10Name } from './icd10.js';
import {
  canReadExchangeDiagnostics, validLaunchUrl, interfaceGroups, interfaceSystems, systemOf, interfaceModes, exchangeTypes, exchangeType, inboundSystems, inboundSample, vitalFields, attachmentCategories,
  attachmentTypes, maximumAttachmentBytes, consentTypes, defaultConsents, questionnaires, selfMeasurements, tjtSubmissions, datasetVariables, measurementText, measurementFieldLabels,
} from './interop.js';
import { studies } from './specialties.js';
import { patientPicker } from './patient-search.js';
import { addButton, inputValue, richText, h, r, field, select, searchableSelect, errorBox, showError, icon, demoBadge, decimal, decimalText, decimalInput, downloadFile, footer } from './views.js';
import { activeEncounter } from './adt.js';
import { outsidePanel } from './outside-records.js';
import { mountDiagnostics } from './exchange-diagnostics.js';
import { hasRestrictedDataAccess } from './data-access.js';
import { allows } from './permissions.js';

let app = null, currentAttachment = null;
const observationLabel = key => t(vitalSigns.find(sign => sign.id === key)?.label || key);
const ix = () => app.state.interop || { systems: [], devices: [], rules: [], messages: [], rows: [], attachments: [] };
const user = () => app.state.currentUser;
const technicalUser = () => canReadExchangeDiagnostics(user());
const canViewTechnical = () => technicalUser() && !app.record().restricted;
const canAttach = () => ['doctor', 'resident', 'nurse', 'physiotherapist'].includes(user()?.role);
const canExchange = () => ['doctor', 'resident', 'nurse'].includes(user()?.role);
const statusBadge = status => `<span class="badge ${{ Accepted: 'teal', Processed: 'teal', Rejected: 'news-high', Failed: 'amber', Open: 'news-high', Acknowledged: 'neutral', 'Entered in error': 'neutral' }[status] || 'neutral'}">${h(t(status))}</span>`;
const systemName = id => r(systemOf(id)?.label || id);
const panel = (title, body, actions = '', note = '') => `<section class="panel ix-panel"><div class="panel-header"><h2>${h(t(title))} ${demoBadge()}</h2><div class="row wrap">${actions}</div></div><div class="panel-body stack">${note ? `<p class="small muted">${h(t(note))}</p>` : ''}${body}</div></section>`;
const messageRow = item => `<tr><td>${app.stamp(item.at)}</td><td>${h(t(item.direction === 'in' ? 'Inbound' : 'Outbound'))}</td><td>${systemName(item.system)}</td><td>${r(item.label)}${item.addressee ? `<div class="small muted">${h(t('To: {addressee}', { addressee: item.addressee }))}</div>` : ''}</td><td>${statusBadge(item.status)}${item.reason ? `<div class="small">${r(item.reason)}</div>` : item.warning ? `<div class="small muted">${r(item.warning)}</div>` : ''}</td><td><button class="text-button" data-ix-message="${h(item.id)}">${h(t('Open'))}</button></td></tr>`;
const messageTable = items => items.length ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Time'))}</th><th>${h(t('Direction'))}</th><th>${h(t('System'))}</th><th>${h(t('Message'))}</th><th>${h(t('Status'))}</th><th></th></tr></thead><tbody>${items.toReversed().map(messageRow).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No interface messages yet.'))}</p>`;
const launchUrl = (template, patient) => template.replaceAll('{patientId}', encodeURIComponent(patient.id));

// SIM14 5K3: vaccinations sent to the immunisation register, with the way to record one, where staff give medicines.
export function vaccinationList(patientId) {
  if (!app) return { add: '', count: 0, html: '' }; // the medication panels render before the exchange module is installed (and in unit tests)
  const rows = ix().rows.filter(row => row.kind === 'immunisation' && row.patientId === patientId).toSorted((a, b) => Date.parse(b.givenAt || b.at) - Date.parse(a.givenAt || a.at));
  const add = canExchange() && app.state.role === 'clinician' && app.record()?.patient.id === patientId ? addButton('Record vaccination', 'data-ix-exchange="imu-notice"') : '';
  return { add, count: rows.length, html: rows.map(row => `<li>${r(row.vaccine)} · ${h(t('Dose no. {number}', { number: row.doseNumber }))}${row.doseMl != null ? ` · ${h(decimalText(row.doseMl))} mL` : ''}${row.site ? ` · ${r(row.site)}` : ''} · ${h(row.batch)} · ${app.stamp(row.givenAt || row.at)} · ${h(row.by)}</li>`).join('') };
}
export function nationalPortalLinks() {
  return `<span class="patient-portals">
    <a class="secondary-button" href="${h(systemOf('tjt').launchUrl)}" target="_blank" rel="noopener noreferrer" title="${h(t('Open Health management dashboard (TJT)'))}">TJT <span aria-hidden="true">↗</span></a>
  </span>`;
}

function documentResults(patientId) {
  const query = (app.state.ixSearch || '').trim().toLocaleLowerCase();
  const files = ix().attachments.filter(item => item.patientId === patientId && (!query || [item.title, item.category, recordText(item.category), item.fileName, ...item.keywords, item.extracted?.text || ''].join(' ').toLocaleLowerCase().includes(query))).toReversed();
  const thumb = item => item.mime.startsWith('image/') && item.mime !== 'image/tiff' ? `<img src="/api/ehr/attachments/${encodeURIComponent(item.id)}/content" alt="${h(item.title)}" loading="lazy"/>` : `<span class="ix-file-type">${h(attachmentTypes[item.mime])}</span>`;
  return files.length ? `<div class="ix-files">${files.map(item => `<button class="ix-file ${item.status !== 'Current' ? 'voided' : ''}" data-ix-attachment="${h(item.id)}">${thumb(item)}<span><strong>${h(item.title)}</strong><small>${r(item.category)} · ${app.stamp(item.createdAt)}</small><small>${item.keywords.map(word => `#${h(word)}`).join(' ')}</small>${item.status !== 'Current' ? statusBadge(item.status) : ''}</span></button>`).join('')}</div>` : `<p class="empty">${h(t(query ? 'No documents match this search.' : 'No scanned documents or photos yet.'))}</p>`;
}

// Chart view: everything exchanged with external systems for the selected patient.
export function renderExchange() {
  const record = app.record(), patient = record.patient, own = ix().rows.filter(row => row.patientId === patient.id);
  const documents = panel('Documents and photos', `<label class="field ix-search">${h(t('Search by keyword'))}<input type="search" id="ix-search" value="${h(app.state.ixSearch || '')}" placeholder="${h(t('Title, keyword or category…'))}" maxlength="80"/></label>`
    + `<div id="ix-results" aria-live="polite">${documentResults(patient.id)}</div>`,
    canAttach() ? addButton('Attach document or photo', 'data-ix-attach') : '');

  // The default TJT, portal and FHIR links already have dedicated controls.
  const launches = ix().systems.filter(item => item.mode !== 'Off' && validLaunchUrl(item.launchUrl) && item.launchUrl !== systemOf(item.id).launchUrl)
    .map(item => `<a class="secondary-button" href="${h(launchUrl(item.launchUrl, patient))}" target="_blank" rel="noopener noreferrer">${h(t('Open in {system}', { system: recordText(systemOf(item.id).label) }))}</a>`).join('');
  const types = exchangeTypes.filter(type => type.scope !== 'global');
  const groups = Object.keys(interfaceGroups).map(group => [group, types.filter(type => systemOf(type.system).group === group)]).filter(([, list]) => list.length);
  const systems = panel('External systems', groups.map(([group, list]) => `<div><div class="eyebrow">${h(t(interfaceGroups[group]))}</div><div class="ix-actions">${list.map(type => `<button class="secondary-button" data-ix-exchange="${type.id}" ${canExchange() ? '' : 'disabled'}><span>${systemName(type.system)}</span><strong>${h(t(type.label))}</strong></button>`).join('')}</div></div>`).join(''), launches, 'Requests go to local mock systems with fictional data; nothing leaves this computer.');

  const recordLine = row => ({
    immunisation: () => `${h(t('Immunisation'))}: ${r(row.vaccine)} · ${h(t('Dose no. {number}', { number: row.doseNumber }))}${row.givenAt ? ` · ${app.stamp(row.givenAt)}` : ''}${row.site ? ` · ${r(row.site)}` : ''} · ${h(row.batch)}`,
    diet: () => `${h(t('Diet'))}: ${r(row.diet)}`,
    course: () => `${h(t('Radiotherapy'))}: ${h(row.diagnosis)} ${h(row.tnm)} · ${h(t('{done} of {total} fractions', { done: row.delivered, total: row.fractions }))} · ${r(row.status)}${row.firstFractionAt ? ` · ${h(t('First fraction'))} ${app.stamp(row.firstFractionAt)}` : ''}`,
    chemo: () => `${h(t('Chemotherapy'))}: ${r(row.regimen)} · ${h(t('{done} of {total} cycles', { done: row.administered, total: row.cycles }))} · BSA ${app.num(row.bsa)} m²`,
    received: () => `${h(t('Received document'))}: <button class="text-button" data-ix-received="${h(row.id)}">${r(row.title)}</button>`,
    alarm: () => `${statusBadge(row.status)} ${h(t('Device alarm'))}: ${h(row.text)} · ${r(row.source)}${row.status === 'Open' && canExchange() ? ` <button class="text-button" data-ix-ack="${h(row.id)}">${h(t('Acknowledge'))}</button>` : ''}`,
  })[row.kind]?.();
  const lines = own.map(row => [row, recordLine(row)]).filter(([, line]) => line);
  const records = lines.length ? panel('Received and sent data', `<ul class="ix-list">${lines.map(([row, line]) => `<li>${line} <span class="small muted">${app.stamp(row.at || row.time)}</span></li>`).join('')}</ul>`) : '';

  const vaccinations = own.filter(row => row.kind === 'immunisation').toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const passport = vaccinations.length ? panel('Immunisation passport', `<div class="table-scroll"><table><thead><tr>${['Date', 'Vaccine', 'Dose number', 'Batch number', 'Source'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${vaccinations.map(row => `<tr><td>${app.stamp(row.at)}</td><td>${r(row.vaccine)}</td><td>${h(row.doseNumber)}</td><td>${h(row.batch)}</td><td>${r(row.source || row.by)}</td></tr>`).join('')}</tbody></table></div>`) : '';

  const consents = { ...defaultConsents, ...(own.find(row => row.kind === 'consents')?.values || {}) };
  const thread = own.filter(row => row.kind === 'portalMessage');
  const forms = own.filter(row => row.kind === 'questionnaire');
  const portal = panel('Patient portal', `<dl class="source-details">${consentTypes.map(item => `<dt>${h(t(item.label))}</dt><dd>${h(t(consents[item.id] ? 'Yes' : 'No'))}</dd>`).join('')}</dl>`
    + `<div><div class="eyebrow">${h(t('Messages'))}</div>${thread.length ? `<ul class="ix-thread">${thread.map(item => `<li class="${item.from}"><small>${h(item.author)}${item.to ? ` → ${h(item.to)}` : ''} · ${app.stamp(item.at)}</small>${richText(item.text)}</li>`).join('')}</ul>` : `<p class="empty">${h(t('No messages.'))}</p>`}${canExchange() && patient.language?.language && patient.language.language !== 'Estonian' ? `<p class="small" data-ix-reply-language><strong>${h(t('Preferred language'))}:</strong> ${h(t(patient.language.language))}${patient.language.interpreter === 'Yes' ? ` · ${h(t('interpreter needed'))}` : ''}</p>` : ''}${canExchange() ? `<form id="ix-reply" class="row wrap"><textarea data-rich-text id="ix-reply-text" rows="2" aria-label="${h(t('Reply to the patient'))}" placeholder="${h(t('Reply to the patient…'))}" maxlength="2000"></textarea><button class="secondary-button" type="submit">${h(t('Send'))}</button></form>` : ''}</div>`
    + `<div><div class="eyebrow">${h(t('Home measurements'))}</div>${own.filter(row => row.kind === 'measurement').map(row => `<p class="small">${app.stamp(row.at)} · ${h(t(selfMeasurements.find(item => item.id === row.type).label))}: <strong>${h(measurementText(selfMeasurements.find(item => item.id === row.type), row.values, key => t(measurementFieldLabels[key]), app.num))}</strong>${row.flagged ? ` <span class="badge amber">${h(t('Outside the target range'))}</span>` : ''}</p>`).join('') || `<p class="empty">${h(t('No home measurements.'))}</p>`}</div>`
    + `<div><div class="eyebrow">${h(t('Questionnaires'))}</div>${forms.map(row => `<p class="small">${h(t(questionnaires.find(item => item.id === row.questionnaireId).label))} · ${r(row.status)}${row.status === 'Completed' ? ` · ${h(t('Score {score}', { score: row.score }))} · ${h(t(row.band))}` : ''}</p>`).join('') || `<p class="empty">${h(t('No questionnaires assigned.'))}</p>`}</div>`,
    `${canExchange() ? `<button class="secondary-button" data-ix-questionnaire>${h(t('Assign questionnaire'))}</button>` : ''}<a class="secondary-button" href="/portal/" target="_blank" rel="noopener">${h(t('Open the patient portal'))}</a>`);

  const submitted = tjtSubmissions(record, ix().messages), sentLabel = item => item.logged ? `<button class="text-button" data-ix-message="${h(item.messageId)}">${r(item.label)}</button>` : `${r(item.label)}${item.messageId ? ` · ${h(item.messageId)}` : ''}`;
  const tjt = panel('TJT publication overview (demo)', `<p>${h(t('This list shows local test acknowledgements, not confirmation of visibility in the live TJT.'))}</p><ul>${submitted.map(item => `<li>${sentLabel(item)} · ${app.stamp(item.at)} · ${h(t(item.status))}</li>`).join('') || `<li>${h(t('No national documents submitted in this demo.'))}</li>`}</ul>`);
  const technical = canViewTechnical();
  const control = technical ? `<button type="button" class="secondary-button" data-ix-technical aria-expanded="false" aria-controls="ix-technical">${icon('settings')}${h(t('Technical details'))}</button>` : '';
  return app.heading('Data exchange', '', control) + `<div class="stack ix-exchange">
    ${technical ? '<div id="ix-technical" class="panel" hidden></div>' : ''}
    ${failedExchanges(patient.id)}
    ${outsidePanel(app)}
    <div class="ix-columns">
      <div class="stack">${documents}${records}${passport}${portal}${tjt}</div>
      ${systems}
    </div>
  </div>`;
}

function failedExchanges(patientId) {
  const messages = ix().messages.filter(item => item.patientId === patientId);
  const retried = new Set(messages.map(item => item.retryOf));
  const failed = messages.filter(item => item.direction === 'out' && item.status === 'Failed' && !retried.has(item.id));
  if (!failed.length) return '';
  const review = !hasRestrictedDataAccess(user()) && (allows(user(), 'exchangeData') || user()?.admin);
  return panel('Failed transmissions', `<ul class="ix-list">${failed.map(item => `<li>${r(item.documentLabel || item.label)} · ${app.stamp(item.at)}
    ${item.reason ? `<span class="small">${r(item.reason)}</span>` : ''}
    ${review ? `<button class="text-button" data-ix-message="${h(item.id)}">${h(t('Open'))}</button>` : ''}</li>`).join('')}</ul>`);
}

// Attachments.
// Encode the displayed frame locally. Bound the long edge and shrink noisy frames until they fit.
function photoJpeg(video) {
  const canvas = document.createElement('canvas');
  const longest = Math.max(video.videoWidth, video.videoHeight);
  for (let edge = Math.min(1920, longest); edge > 0; edge = Math.floor(edge * 0.8)) {
    canvas.width = Math.round(video.videoWidth * edge / longest);
    canvas.height = Math.round(video.videoHeight * edge / longest);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', 0.9);
    if (url.startsWith('data:image/jpeg;base64,') && url.length * 0.75 <= maximumAttachmentBytes) return url;
  }
  throw new Error('Camera unavailable. Check that the camera is connected and free to use.');
}

function showAttach(bodyMarkId = '') {
  const record = app.record();
  app.openDialog('Attach document or photo', `${app.patientIdentity()}<form id="ix-attach-form" class="stack" data-body-mark="${h(bodyMarkId)}">
    <div class="ix-file-choice">
      ${field('File', `<input type="file" id="ix-file" accept="${Object.keys(attachmentTypes).join(',')}" aria-label="${h(t('File'))}"/>`)}
      ${navigator.mediaDevices?.getUserMedia ? `<button type="button" class="secondary-button" id="ix-camera">${icon('camera')}<span>${h(t('Take photo'))}</span></button>` : ''}
      <button type="button" class="text-button" id="ix-remove-photo" hidden>${h(t('Remove photo'))}</button>
    </div>
    <img hidden id="ix-photo" alt="${h(t('Photo preview'))}"/>
    <p class="small muted" id="ix-file-hint">${h(t('PDF, JPEG, PNG, WebP, GIF or TIFF, up to 2 MB.'))}</p>
    <div class="field-grid">${field('Title', `<input id="ix-title" maxlength="120" autocomplete="off"/>`)}${field('Category', select('ix-category', 'Category', attachmentCategories.map(item => [item, r(item)])))}</div>
    <div class="field-grid">${field('Encounter', searchableSelect('ix-encounter', 'Encounter', record.encounters.filter(item => item.status !== 'Cancelled').map(item => [item.id, r(item.label)]), app.state.encounterId === 'all' ? record.encounters[0]?.id : app.state.encounterId))}${field('Keywords', `<input id="ix-keywords" maxlength="300" placeholder="${h(t('Comma separated'))}" autocomplete="off"/>`)}</div>${operationChoice(record)}${errorBox()}</form>`,
  footer('ix-attach-form', 'Attach'), 'Documents and photos');
  const form = app.dialog.querySelector('#ix-attach-form'), category = form.querySelector('#ix-category');
  if (bodyMarkId) category.value = 'Clinical photo';
  const camera = form.querySelector('#ix-camera'), file = form.querySelector('#ix-file'), preview = form.querySelector('#ix-photo');
  if (!camera) return;
  const remove = form.querySelector('#ix-remove-photo');
  let autoCategory = !bodyMarkId;
  category.onchange = () => { autoCategory = false; };
  function setPhoto(url) {
    if (url) preview.src = url;
    else preview.removeAttribute('src');
    preview.hidden = remove.hidden = !url;
    file.closest('.field').hidden = form.querySelector('#ix-file-hint').hidden = Boolean(url);
    file.value = '';
    if (autoCategory) category.value = url ? 'Clinical photo' : attachmentCategories[0];
    camera.querySelector('span').textContent = url ? t('Retake photo') : t('Take photo');
  }
  camera.onclick = () => openCamera(camera, video => setPhoto(photoJpeg(video)));
  remove.onclick = () => setPhoto(null);
}
// An attachment can belong to one of the patient's operations or procedures; the operation note lists it.
function operationChoice(record) {
  const operations = (app.state.orIcu?.operations || []).filter(item => item.patientId === record.patient.id && item.status !== 'Cancelled');
  return operations.length ? field('Operation or procedure', searchableSelect('ix-operation', 'Operation or procedure', [['', h(t('None'))], ...operations.map(item => [item.id, `${r(item.label)} · ${item.start ? app.stamp(item.start) : h(t(item.status))}`])], '')) : '';
}
async function submitAttach() {
  const form = app.dialog.querySelector('#ix-attach-form'), patientId = app.state.patientId;
  const file = form.querySelector('#ix-file').files[0], value = id => form.querySelector(id)?.value;
  let data = form.querySelector('#ix-photo').src.split(',')[1];
  if (file) {
    if (!attachmentTypes[file.type]) return showError('Attach a PDF, JPEG, PNG, WebP, GIF or TIFF file.');
    if (file.size > maximumAttachmentBytes) return showError('The file is larger than 2 MB.');
    data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); reader.onerror = reject; reader.readAsDataURL(file); });
    if (!form.isConnected || patientId !== app.state.patientId || file !== form.querySelector('#ix-file').files[0]) return;
  }
  if (!data) return showError('Choose a file.');
  app.saveChange('attachments', { patientId, encounterId: value('#ix-encounter'), title: value('#ix-title'), category: value('#ix-category'), keywords: value('#ix-keywords'), fileName: file?.name ?? 'photo.jpg', mime: file?.type ?? 'image/jpeg', data, ...(form.dataset.bodyMark ? { bodyMarkId: form.dataset.bodyMark } : {}), ...(value('#ix-operation') ? { operationId: value('#ix-operation') } : {}) }, 'Document attached.', { errorId: 'dialog-error' });
}
export function showAttachment(id) {
  const item = ix().attachments.find(entry => entry.id === id);
  if (!item) return;
  currentAttachment = item.id;
  const url = `/api/ehr/attachments/${encodeURIComponent(item.id)}/content`, image = item.mime.startsWith('image/') && item.mime !== 'image/tiff';
  const values = item.extracted?.values || [];
  app.openDialog(item.title, `${app.patientIdentity()}${image ? `<img class="ix-preview" src="${url}" alt="${h(item.title)}"/>` : `<p><a class="secondary-button" href="${url}" target="_blank" rel="noopener">${h(t('Open {type} file', { type: attachmentTypes[item.mime] }))}</a></p>`}
    <dl class="source-details"><dt>${h(t('Category'))}</dt><dd>${r(item.category)}</dd><dt>${h(t('Keywords'))}</dt><dd>${item.keywords.map(word => h(word)).join(', ') || '—'}</dd><dt>${h(t('File'))}</dt><dd>${h(item.fileName)} · ${app.num(Math.round(item.size / 1024))} kB</dd><dt>${h(t('Added'))}</dt><dd>${h(item.createdBy)} · ${app.stamp(item.createdAt)}</dd>${item.status !== 'Current' ? `<dt>${h(t('Status'))}</dt><dd>${statusBadge(item.status)} ${h(item.voidReason)} · ${h(item.voidedBy)}</dd>` : ''}</dl>
    ${item.extracted ? `<div class="report-block"><div class="eyebrow">${h(t('Data extracted from the PDF'))}</div>${values.length ? `<dl class="source-details">${values.map(value => `<dt>${h(value.label)}</dt><dd>${app.num(value.value)} ${h(value.unit)}</dd>`).join('')}</dl>` : `<p class="small muted">${h(t('No labelled values found.'))}</p>`}<details><summary>${h(t('Extracted text'))}</summary><pre class="ix-pre">${h(item.extracted.text)}</pre></details></div>` : ''}
    ${item.status === 'Current' ? `<form id="ix-void-form" class="row wrap" hidden><input id="ix-void-reason" aria-label="${h(t('Reason'))}" placeholder="${h(t('Reason'))}" maxlength="200"/><button class="secondary-button" type="submit">${h(t('Mark as entered in error'))}</button></form>` : ''}${errorBox()}`,
  `${item.status === 'Current' && item.mime === 'application/pdf' && canAttach() ? `<button class="secondary-button" data-ix-extract="${h(item.id)}">${h(t('Extract data'))}</button>` : ''}${item.status === 'Current' && (item.createdById === user()?.id || user()?.admin) ? `<button class="secondary-button" data-ix-void-open>${h(t('Entered in error…'))}</button>` : ''}`, 'Documents and photos');
}

// Outbound exchanges: one generic form from the field definitions; the reply is shown in the dialog.
function exchangeForm(typeId) {
  const type = exchangeType(typeId), record = type.scope === 'global' ? null : app.record();
  const control = item => {
    // An outpatient visit's summary to the GP is the outpatient discharge summary, so that type is preselected there.
    if (item.type === 'select') return select(`ix-in-${item.id}`, item.label, item.options.map(([value, label]) => [value, r(label)]), item.id === 'documentType' && current?.type === 'Outpatient' ? 'outpatient-epicrisis' : undefined);
    if (item.id === 'doseGy') return `<input ${decimalInput} id="ix-in-${item.id}" min="${item.min}" max="${item.max}" value="${h(decimalText(item.min))}" aria-label="${h(t(item.label))}"/>`;
    if (item.type === 'decimal') return `<input ${decimalInput} id="ix-in-${item.id}" aria-label="${h(t(item.label))}"/>`;
    if (item.type === 'number') return `<input type="number" id="ix-in-${item.id}" min="${item.min}" max="${item.max}" step="1" value="${item.min}" aria-label="${h(t(item.label))}"/>`;
    // A discharge to another institution names its receiving unit, so the document's addressee starts from it.
    if (item.type === 'text') return `<input id="ix-in-${item.id}" maxlength="${item.max}" autocomplete="off" aria-label="${h(t(item.label))}" value="${h(item.id === 'addressee' ? current?.receivingHospital || '' : '')}"/>`;
    if (item.type === 'diagnosis') return searchableSelect(`ix-in-${item.id}`, item.label, (record.diagnoses || []).filter(entry => entry.status !== 'Entered in error').map(entry => [entry.code, `${h(entry.code)} · ${h(icd10Name(entry.code, getLanguage()))}`]));
    if (item.type === 'appointment') return searchableSelect(`ix-in-${item.id}`, item.label, (app.state.outpatient?.appointments || []).filter(entry => entry.patientId === record.patient.id && entry.visitType === 'Day hospital').map(entry => [entry.id, `${app.stamp(entry.start)} · ${r(entry.clinic)}`]));
    return searchableSelect(`ix-in-${item.id}`, item.label, (app.state.imagingOrders || []).filter(entry => entry.patientId === record.patient.id && entry.status === 'ordered').map(entry => [entry.id, `${r(entry.label)} · ${h(entry.accession)}`]));
  };
  const encounters = record ? record.encounters.filter(item => item.status !== 'Cancelled') : [];
  const current = encounters.find(item => item.id === app.state.encounterId) || activeEncounter({ encounters }) || encounters[0];
  app.openDialog(type.label, `${record ? app.patientIdentity() : ''}<form id="ix-exchange-form" class="stack" data-type="${type.id}"><p class="small">${systemName(type.system)} · ${h(r(systemOf(type.system).protocol))} ${demoBadge()}</p>
    ${type.scope === 'encounter' ? field('Encounter', searchableSelect('ix-encounter', 'Encounter', encounters.map(item => [item.id, r(item.label)]), current?.id)) : ''}${type.fields.map(item => item.type === 'datetime' ? app.timeField(`ix-in-${item.id}`, item.label, getDemoNow()) : field(item.label, control(item))).join('')}${errorBox()}</form>`,
  footer('ix-exchange-form', 'Send'), 'External systems');
}
async function post(path, body, onDone) {
  const card = app.dialog.querySelector('.dialog-body');
  const button = app.dialog.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  try { app.applyWorkspace(await app.api(path, body)); }
  catch (error) { if (button) button.disabled = false; showError(error.message); return; }
  app.render();
  if (!card.isConnected) return;
  app.closeDialog();
  onDone();
}
function submitExchange(form) {
  const type = exchangeType(form.dataset.type), clientRef = `ix-${Date.now()}`;
  let input;
  try { input = Object.fromEntries(type.fields.map(item => { const element = form.querySelector(`#ix-in-${item.id}`); return [item.id, item.type === 'datetime' ? app.readInputTime(`#ix-in-${item.id}`) || null : item.type === 'decimal' ? (element.value.trim() ? decimal(element.value) : null) : item.id === 'doseGy' ? decimal(element.value) : item.type === 'number' ? element.valueAsNumber : inputValue(element)]; })); }
  catch (error) { return showError(error.message); }
  post('interop/exchange', { type: type.id, ...(type.scope !== 'global' ? { patientId: app.state.patientId } : {}), ...(type.scope === 'encounter' ? { encounterId: form.querySelector('#ix-encounter').value } : {}), input, clientRef },
    () => showMessage(ix().messages.findLast(item => item.clientRef === clientRef)?.id));
}
async function showMessage(id) {
  if (!id) return;
  let message;
  try { message = await app.api(`interface-messages/${encodeURIComponent(id)}`); } catch (error) { app.feedback(error.message, true); app.render(); return; }
  const technical = technicalUser();
  const correlation = message.envelope?.['X-Road-Id'] || (message.request?.startsWith('MSH|') && message.request.split(/[\r\n]/, 1)[0].split('|')[9]) || message.clientRef;
  const httpStatus = /^HTTP(?:\/[\d.]+)? (\d{3})\b/.exec(message.response)?.[1];
  const diagnostics = technical ? `<dt>${h(t('Correlation ID'))}</dt><dd>${h(correlation || t('Not recorded'))}</dd>
    <dt>${h(t('HTTP status'))}</dt><dd>${h(httpStatus || t('Not recorded'))}</dd>
    <dt>${h(t('Local processing'))}</dt><dd>${Number.isFinite(message.processingMs) ? `${message.processingMs} ms` : h(t('Not recorded'))}</dd>` : '';
  const pre = (label, text) => `<details><summary>${h(t(label))}</summary><pre class="ix-pre">${h(text)}</pre></details>`;
  // A declarations answer reads as translated fields beside the wish recorded in this hospital.
  let answer = null;
  try { answer = JSON.parse(message.response); } catch {}
  const wish = app.records().find(item => item.patient.id === message.patientId)?.patient.directives?.organDonor || 'Not recorded';
  const declarations = answer && typeof answer === 'object' && 'organDonation' in answer ? `<dl class="source-details"><dt>${h(t('National declarations of intent'))}</dt><dd>${h(t('Organ donation: {value}', { value: t(answer.organDonation) }))} · ${h(t('Blood transfusion: {value}', { value: t(answer.bloodTransfusion === 'Consents' ? 'consents' : answer.bloodTransfusion) }))}</dd><dt>${h(t('Organ donation wish'))}</dt><dd>${h(t(wish))}</dd></dl>` : '';
  app.openDialog(message.label, `<p>${statusBadge(message.status)} ${h(t(message.direction === 'in' ? 'Inbound' : 'Outbound'))} · ${systemName(message.system)}${message.vendor ? ` · ${h(message.vendor)}` : ''} ${demoBadge()}</p>
    ${message.reason ? `<p class="dialog-error">${r(message.reason)}</p>` : ''}${message.warning ? `<p class="small"><strong>${r(message.warning)}</strong></p>` : ''}
    <dl class="source-details"><dt>${h(t('Message id'))}</dt><dd>${h(message.id)}</dd><dt>${h(t('Time'))}</dt><dd>${app.stamp(message.at)}</dd><dt>${h(t('Sent by'))}</dt><dd>${h(message.by)}</dd>${message.input?.addressee?.trim() ? `<dt>${h(t('Addressee'))}</dt><dd>${h(message.input.addressee.trim())}</dd>` : ''}${message.retryOf ? `<dt>${h(t('Retry of'))}</dt><dd>${h(message.retryOf)}</dd>` : ''}${diagnostics}</dl>${declarations}
    ${technical && message.envelope ? pre('X-Road headers', Object.entries(message.envelope).map(([key, value]) => `${key}: ${value}`).join('\n')) : ''}${technical ? pre(message.direction === 'in' ? 'Received message' : 'Request', message.request) : ''}${technical || message.status === 'Accepted' ? pre(message.direction === 'in' ? 'Acknowledgement' : 'Response', message.response) : ''}${errorBox()}`,
  `${technical ? `<a class="secondary-button" href="/api/ehr/interface-messages/${encodeURIComponent(message.id)}?download=1" download>${h(t('Download as text'))}</a>` : ''}${message.status === 'Failed' && message.direction === 'out' ? `<button class="primary-button" data-ix-retry="${h(message.id)}">${h(t('Send again'))}</button>` : ''}`, 'Interface message');
}
function retry(id) {
  const clientRef = `ix-${Date.now()}`;
  post(`interface-messages/${encodeURIComponent(id)}/retry`, { clientRef }, () => showMessage(ix().messages.findLast(item => item.clientRef === clientRef)?.id));
}
async function loadGenerated(details) {
  if (details.dataset.loaded) return;
  details.dataset.loaded = 'true';
  const list = details.querySelector('#ix-hl7-list');
  try {
    const { messages } = await app.api(`patients/${encodeURIComponent(app.state.patientId)}/hl7`);
    list.innerHTML = messages.map(item => `<details><summary>${h(item.type)} → ${systemName(item.system)} · ${item.at ? app.stamp(item.at) : ''}</summary><pre class="ix-pre">${h(item.text)}</pre></details>`).join('') || `<p class="empty">${h(t('No messages.'))}</p>`;
  } catch (error) { list.innerHTML = `<p class="dialog-error">${h(t(error.message))}</p>`; }
}
function showReceived(id) {
  const row = ix().rows.find(item => item.id === id);
  if (row) app.openDialog(row.title, `${app.patientIdentity()}<p class="small muted">${r(row.source)} · ${app.stamp(row.at)} ${demoBadge()}</p><div class="report-block">${row.text.split('\n').map(line => `<p>${h(line)}</p>`).join('')}</div>`, undefined, 'Received document');
}
function showQuestionnaire() {
  app.openDialog('Assign questionnaire', `${app.patientIdentity()}<form id="ix-questionnaire-form" class="stack">${field('Questionnaire', searchableSelect('ix-questionnaire', 'Questionnaire', questionnaires.map(item => [item.id, h(t(item.label))])))}<p class="small muted">${h(t('The patient fills it in the patient portal; the score is added to the chart.'))}</p>${errorBox()}</form>`,
    footer('ix-questionnaire-form', 'Assign'), 'Patient portal');
}

// Administration · Interfaces.
const consoleState = { system: 'monitor', patientId: null, status: '', systemFilter: '' };
export function renderInterfaceAdmin() {
  const config = Object.fromEntries(ix().systems.map(item => [item.id, item]));
  const systems = `<div class="table-scroll"><table><thead><tr><th>${h(t('System'))}</th><th>${h(t('Group'))}</th><th>${h(t('Protocol'))}</th><th>${h(t('Connection'))}</th><th>${h(t('Vendor'))}</th><th></th></tr></thead><tbody>${interfaceSystems.map(system => `<tr><td>${r(system.label)}</td><td>${h(t(interfaceGroups[system.group]))}</td><td>${r(system.protocol)}</td><td>${statusBadge(config[system.id]?.mode)}</td><td>${h(config[system.id]?.vendor || '')}</td><td><button class="text-button" data-ix-system="${system.id}">${icon('edit')}${h(t('Edit'))}</button></td></tr>`).join('')}</tbody></table></div>`;
  const devices = ix().devices.map(device => `<div class="report-block"><div class="spread"><strong>${h(device.name)}</strong><span>${statusBadge(device.enabled ? 'Online' : 'Off')} ${h(device.messageType)}${device.alarms ? '' : ` · ${h(t('Alarms off'))}`}</span></div><div class="table-scroll"><table><thead><tr><th>${h(t('Device code'))}</th><th>${h(t('Observation'))}</th><th>${h(t('Unit'))}</th><th>${h(t('Conversion'))}</th></tr></thead><tbody>${device.mappings.map(item => `<tr><td>${h(item.code)}</td><td>${h(observationLabel(item.field))}</td><td>${h(item.unit)}</td><td>× ${app.num(item.factor)} ${item.offset < 0 ? '−' : '+'} ${app.num(Math.abs(item.offset))}</td></tr>`).join('')}</tbody></table></div><button class="text-button" data-ix-device="${h(device.id)}">${icon('edit')}${h(t('Edit mapping'))}</button></div>`).join('');
  const rules = `<ul class="ix-list">${ix().rules.map(rule => `<li><label class="check-row"><input type="checkbox" data-ix-rule="${rule.id}" ${rule.enabled ? 'checked' : ''}/> ${h(t(rule.label))}</label></li>`).join('')}</ul>`;
  const globals = `<div class="ix-actions">${exchangeTypes.filter(type => type.scope === 'global').map(type => `<button class="secondary-button" data-ix-exchange="${type.id}"><span>${systemName(type.system)}</span><strong>${h(t(type.label))}</strong></button>`).join('')}<button class="secondary-button" data-ix-dataset><span>${systemName('research')}</span><strong>${h(t('Study dataset extract (CSV, REDCap layout)'))}</strong></button></div>`;
  consoleState.patientId ||= app.state.patientId;
  const inbound = `<form id="ix-console" class="stack"><div class="field-grid">${field('System', select('ix-console-system', 'System', inboundSystems.map(id => [id, systemName(id)]), consoleState.system))}${patientPicker('ix-console-patient', 'Patient', app.records(), consoleState.patientId)}</div>
    ${field('Message', `<textarea id="ix-console-text" rows="8" maxlength="20000" spellcheck="false" class="ix-pre"></textarea>`)}<div class="row wrap"><button type="button" class="secondary-button" data-ix-sample>${h(t('Insert sample message'))}</button><button type="submit" class="primary-button">${h(t('Process message'))}</button></div><div id="ix-console-result" role="status"></div></form>`;
  const filtered = ix().messages.filter(item => (!consoleState.status || item.status === consoleState.status) && (!consoleState.systemFilter || item.system === consoleState.systemFilter));
  const log = `<div class="row wrap">${field('System', select('ix-filter-system', 'System', [['', h(t('All systems'))], ...interfaceSystems.map(item => [item.id, r(item.label)])], consoleState.systemFilter))}${field('Status', select('ix-filter-status', 'Status', [['', h(t('All statuses'))], ...['Accepted', 'Processed', 'Rejected', 'Failed'].map(item => [item, h(t(item))])], consoleState.status))}</div>${messageTable(filtered)}`;
  return `<div class="ix-grid">${panel('Connected systems', systems, '', 'Every connection is a local mock. Simulated outage makes requests fail so the retry workflow can be tried.')}
    ${panel('Medical device interfaces', devices, addButton('Add device interface', 'data-ix-device=""'), 'Received codes are mapped to observations with a unit conversion (value × factor + offset).')}
    ${panel('Follow-up rules', rules, '', 'Commands run automatically when matching data arrives.')}
    ${panel('Scheduled exports', globals)}
    ${panel('Inbound test console', inbound, '', 'Paste or generate an HL7 message as the external system would send it. Invalid messages are rejected and logged with the reason.')}
    ${panel('Interface message log', log, `<a class="secondary-button" href="/api/ehr/fhir/metadata" target="_blank" rel="noopener">${h(t('FHIR capability statement'))}</a>`)}</div>`;
}
// Study dataset extract: the administrator picks the study and variables; the server builds the file (GET /interop/dataset).
function datasetDialog() {
  const variables = datasetVariables(app.state.admin?.config);
  app.openDialog('Study dataset extract (CSV, REDCap layout)', `<form id="ix-dataset-form" class="stack"><p class="small muted">${h(t('One row per subject enrolled in the study, identified only by the study subject number (REDCap record_id); no name, personal code or birth date. Charts you may not read are left out. The extract is logged.'))}</p><p class="small muted">${h(t('Laboratory variables include unit, measurement time and source columns. Diagnosis variables include certainty. Missing source or certainty is marked as not recorded.'))}</p>${field('Study', searchableSelect('ix-dataset-study', 'Study', studies.map(item => [item.id, h(t(item.label))])))}<fieldset><legend>${h(t('Variables'))}</legend><div class="choice-list">${variables.map(item => `<label><input type="checkbox" name="ix-dataset-variable" value="${item.id}" ${['age', 'sex', 'consent_date', 'main_diagnosis'].includes(item.id) ? 'checked' : ''}/>${h(t(item.label))} <code class="small muted">${item.id}</code></label>`).join('')}</div></fieldset>${errorBox()}</form>`,
    footer('ix-dataset-form', 'Download CSV'), 'Interfaces');
}
async function submitDataset(form) {
  const study = form.querySelector('#ix-dataset-study').value, ids = [...form.querySelectorAll('[name="ix-dataset-variable"]:checked')].map(input => input.value);
  try {
    const file = await app.fetchExport(`interop/dataset?study=${encodeURIComponent(study)}&fields=${ids.join(',')}`);
    downloadFile(`${study}-dataset.csv`, file, 'text/csv;charset=utf-8');
  } catch (error) { showError(t(error.message)); }
}
function showSystem(id) {
  const system = systemOf(id), current = ix().systems.find(item => item.id === id) || {};
  app.openDialog(system.label, `<form id="ix-system-form" class="stack" data-system="${id}">${field('Connection', select('ix-mode', 'Connection', interfaceModes.map(item => [item, h(t(item))]), current.mode))}${system.vendors ? field('Vendor', select('ix-vendor', 'Vendor', system.vendors.map(item => [item, h(item)]), current.vendor)) : ''}${field('Launch address', `<input id="ix-launch" maxlength="300" value="${h(current.launchUrl || '')}" placeholder="/api/ehr/fhir/Patient/{patientId}"/>`)}<p class="small muted">${h(t('Only local launch paths can include {patientId}. External links must use HTTPS and cannot include patient fields.'))}</p>${errorBox()}</form>`,
    footer('ix-system-form', 'Save changes'), 'Interfaces');
}
function showDevice(id) {
  const device = ix().devices.find(item => item.id === id) || { id: '', name: '', enabled: true, alarms: true, mappings: [] };
  const rows = [...device.mappings, { code: '', field: 'heartRate', unit: '', factor: 1, offset: 0 }];
  app.openDialog(id ? 'Edit device interface' : 'Add device interface', `<form id="ix-device-form" class="stack" data-device="${h(device.id)}">${id ? '' : field('Interface id', `<input id="ix-device-id" maxlength="30" placeholder="ward-monitor" autocomplete="off"/>`)}${field('Name', `<input id="ix-device-name" maxlength="80" value="${h(device.name)}"/>`)}
    <label class="check-row"><input type="checkbox" id="ix-device-enabled" ${device.enabled ? 'checked' : ''}/> ${h(t('Interface on'))}</label><label class="check-row"><input type="checkbox" id="ix-device-alarms" ${device.alarms ? 'checked' : ''}/> ${h(t('Open alarms for values outside the limits'))}</label>
    <div class="table-scroll"><table><thead><tr><th>${h(t('Device code'))}</th><th>${h(t('Observation'))}</th><th>${h(t('Unit'))}</th><th>${h(t('Factor'))}</th><th>${h(t('Offset'))}</th></tr></thead><tbody>${rows.map((item, index) => `<tr data-ix-mapping="${index}"><td><input name="code" value="${h(item.code)}" maxlength="30" aria-label="${h(t('Device code'))}"/></td><td>${select(`ix-map-field-${index}`, 'Observation', vitalFields.map(key => [key, h(observationLabel(key))]), item.field)}</td><td><input name="unit" value="${h(item.unit)}" maxlength="12" aria-label="${h(t('Unit'))}"/></td><td><input name="factor" ${decimalInput} value="${h(decimalText(item.factor))}" aria-label="${h(t('Factor'))}"/></td><td><input name="offset" ${decimalInput} value="${h(decimalText(item.offset))}" aria-label="${h(t('Offset'))}"/></td></tr>`).join('')}</tbody></table></div><p class="small muted">${h(t('Leave the code empty to remove a row.'))}</p>${errorBox()}</form>`,
  footer('ix-device-form', 'Save changes'), 'Interfaces');
}
function sample() {
  const form = app.dialog.open ? null : app.root.querySelector('#ix-console');
  if (!form) return;
  const system = form.querySelector('#ix-console-system').value, record = app.records().find(item => item.patient.id === form.querySelector('#ix-console-patient').value);
  const own = kind => ix().rows.filter(row => row.kind === kind && row.patientId === record.patient.id);
  const context = { records: app.records(), orders: app.state.orders, staffUpdates: app.state.staffUpdates };
  const labItem = getStaffItems({ role: 'laboratory', ...context }).find(item => item.patientId === record.patient.id && !['Released', 'Cancelled'].includes(item.status));
  const imaging = getStaffItems({ role: 'radiology', ...context }).filter(item => item.patientId === record.patient.id && item.imagingOrderId && item.status !== 'Performed' && item.status !== 'Released');
  const order = (app.state.imagingOrders || []).find(item => imaging.some(entry => entry.imagingOrderId === item.id));
  form.querySelector('#ix-console-text').value = inboundSample(system, { patient: record.patient, at: new Date(Date.parse('2026-12-04T10:00:00+02:00')).toISOString(), order, labItem: labItem && { id: labItem.id, testIds: workItemTestIds(labItem, context) }, course: own('course').find(row => row.rvCourseId) || own('course')[0], chemo: own('chemo')[0], refTests: tests });
}
async function submitConsole(form) {
  const result = form.querySelector('#ix-console-result'), system = form.querySelector('#ix-console-system').value;
  try { app.applyWorkspace(await app.api(`interfaces/${system}/messages`, { message: form.querySelector('#ix-console-text').value })); }
  catch (error) { result.innerHTML = `<p class="dialog-error">${h(t(error.message))}</p>`; return; }
  const message = ix().messages.at(-1), text = form.querySelector('#ix-console-text').value;
  app.render();
  const again = app.root.querySelector('#ix-console');
  if (again) {
    again.querySelector('#ix-console-text').value = text;
    again.querySelector('#ix-console-result').innerHTML = `<p>${statusBadge(message.status)} ${message.reason ? r(message.reason) : r(message.warning || '')} <button type="button" class="text-button" data-ix-message="${h(message.id)}">${h(t('Open'))}</button></p>`;
  }
}

export function installInterop(context) {
  app = context;
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./interop.css', import.meta.url).href }));
  const click = event => {
    const target = event.target.closest('[data-ix-technical], [data-ix-dataset], [data-ix-attach], [data-ix-attachment], [data-ix-exchange], [data-ix-message], [data-ix-retry], [data-ix-ack], [data-ix-received], [data-ix-questionnaire], [data-ix-extract], [data-ix-void-open], [data-ix-system], [data-ix-device], [data-ix-sample]');
    if (!target) return;
    const data = target.dataset;
    if (target.hasAttribute('data-ix-technical')) {
      const section = app.root.querySelector('#ix-technical');
      if (!section || !canViewTechnical()) return;
      if (!section.hasChildNodes()) mountDiagnostics(section, app);
      section.hidden = !section.hidden;
      target.setAttribute('aria-expanded', String(!section.hidden));
      return;
    }
    if (target.hasAttribute('data-ix-attach')) return showAttach(target.dataset.ixBodyMark);
    if (data.ixAttachment) return showAttachment(data.ixAttachment);
    if (data.ixExchange) return exchangeForm(data.ixExchange);
    if (target.hasAttribute('data-ix-dataset')) return datasetDialog();
    if (data.ixMessage) return showMessage(data.ixMessage);
    if (data.ixRetry) return retry(data.ixRetry);
    if (data.ixAck) return app.saveChange(`interop/alarms/${encodeURIComponent(data.ixAck)}/acknowledge`, {}, 'Alarm acknowledged.');
    if (data.ixReceived) return showReceived(data.ixReceived);
    if (target.hasAttribute('data-ix-questionnaire')) return showQuestionnaire();
    if (data.ixExtract) return app.saveChange(`attachments/${encodeURIComponent(data.ixExtract)}/extract`, {}, 'Data extracted from the PDF.', { errorId: 'dialog-error', afterSave: () => showAttachment(data.ixExtract) });
    if (target.hasAttribute('data-ix-void-open')) { const form = app.dialog.querySelector('#ix-void-form'); form.hidden = false; form.querySelector('input').focus(); return; }
    if (data.ixSystem) return showSystem(data.ixSystem);
    if (target.hasAttribute('data-ix-device')) return showDevice(data.ixDevice);
    if (target.hasAttribute('data-ix-sample')) return sample();
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.root.addEventListener('input', event => {
    if (event.target.id !== 'ix-search') return;
    app.state.ixSearch = event.target.value;
    app.root.querySelector('#ix-results').innerHTML = documentResults(app.record().patient.id);
  });
  app.root.addEventListener('change', event => {
    if (event.target.dataset.ixRule) return app.saveChange(`admin/interface-rules/${event.target.dataset.ixRule}`, { enabled: event.target.checked }, 'Rule saved.', { method: 'PUT' });
    if (event.target.id === 'ix-console-system') consoleState.system = event.target.value;
    if (event.target.id === 'ix-console-patient') consoleState.patientId = event.target.value;
    if (event.target.id === 'ix-filter-system') { consoleState.systemFilter = event.target.value; app.render(); }
    if (event.target.id === 'ix-filter-status') { consoleState.status = event.target.value; app.render(); }
  });
  app.dialog.addEventListener('change', event => {
    const addressee = app.dialog.querySelector('#ix-in-addressee');
    if (event.target.id === 'ix-encounter' && addressee) addressee.value = app.record().encounters.find(item => item.id === event.target.value)?.receivingHospital || '';
  });
  app.root.addEventListener('toggle', event => { if (event.target.id === 'ix-hl7' && event.target.open) loadGenerated(event.target); }, true);
  app.root.addEventListener('submit', event => {
    if (event.target.id === 'ix-console') { event.preventDefault(); submitConsole(event.target); }
    if (event.target.id === 'ix-reply') { event.preventDefault(); app.saveChange('portal-messages', { patientId: app.state.patientId, text: event.target.querySelector('#ix-reply-text').value }, 'Reply sent to the patient portal.'); }
  });
  app.dialog.addEventListener('submit', event => {
    const form = event.target, value = id => form.querySelector(id).value;
    if (!form.id?.startsWith('ix-')) return;
    event.preventDefault();
    if (form.id === 'ix-attach-form') submitAttach();
    if (form.id === 'ix-exchange-form') submitExchange(form);
    if (form.id === 'ix-dataset-form') submitDataset(form);
    if (form.id === 'ix-void-form') app.saveChange(`attachments/${encodeURIComponent(currentAttachment)}/void`, { reason: value('#ix-void-reason') }, 'Document marked as entered in error.', { errorId: 'dialog-error' });
    if (form.id === 'ix-questionnaire-form') app.saveChange('questionnaires', { patientId: app.state.patientId, questionnaireId: value('#ix-questionnaire') }, 'Questionnaire sent to the patient portal.', { errorId: 'dialog-error' });
    if (form.id === 'ix-system-form') app.saveChange(`admin/interfaces/${form.dataset.system}`, { mode: value('#ix-mode'), vendor: form.querySelector('#ix-vendor')?.value ?? null, launchUrl: value('#ix-launch') }, 'Interface saved.', { method: 'PUT', errorId: 'dialog-error' });
    if (form.id === 'ix-device-form') {
      const mappings = [...form.querySelectorAll('[data-ix-mapping]')].map(row => ({ code: row.querySelector('[name="code"]').value.trim(), field: row.querySelector('select').value, unit: row.querySelector('[name="unit"]').value.trim(), factor: decimal(row.querySelector('[name="factor"]').value), offset: decimal(row.querySelector('[name="offset"]').value) })).filter(item => item.code);
      const id = form.dataset.device || value('#ix-device-id').trim();
      app.saveChange(`admin/device-interfaces/${encodeURIComponent(id)}`, { name: value('#ix-device-name'), enabled: form.querySelector('#ix-device-enabled').checked, alarms: form.querySelector('#ix-device-alarms').checked, mappings }, 'Device interface saved.', { method: 'PUT', errorId: 'dialog-error' });
    }
  });
}
