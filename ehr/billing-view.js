// R10 browser views for billing: the chart's "Services and billing (demo)" block and dialogs (coded service rows with rule
// findings, recording a performed service, coder void and recode, invoices, corrections, prepaid plans with advance
// invoices, debt queries) and the Administration "Billing (demo)" tab (invoices, treatment volumes, interface log).
// The rules are shared with the API (ehr/billing.js); the billing system is a labelled local mock.
import { sample } from './catalogue-data.js';
import { billingChoices, billingService } from './demo-catalogues.js';
import { t, recordText, getLanguage } from './i18n.js';
import { getDemoNow, tallinnDate, today } from './model.js';
import { activeOn, codeOn, listOf, serviceKinds } from './admin.js';
import { insuranceAt } from './patient-case.js';
import {
  billingCoverage, existingInvoice, fundingLabels, openAdvances, serviceRows, rowsForPayer, ruleFindings, blocking, invoiceRows, priceRows, invoiceTotal, rowDelta, volumeReport, volumeExceeded, debtStatus,
  canRecordService, canInitiateInvoice, canViewBilling, canRetryInvoice, canCreditInvoice, canCode, canCheckDebt,
} from './billing.js';
import { h, r, field, select, searchableSelect, footer, errorBox, icon, value, demoBadge, menuItem, decimal, decimalInput } from './views.js';

let app;
const billing = () => app.state.billing || { stored: [], invoices: [], messages: [], plans: [] };
const config = () => app.state.admin?.config || { services: [], payers: [], rules: [], volumes: [], orgUnits: [] };
const user = () => app.state.currentUser;
export const money = value => new Intl.NumberFormat(getLanguage() === 'et' ? 'et-EE' : 'en-GB', { style: 'currency', currency: 'EUR' }).format(value);

const context = () => ({ config: config(), orders: app.state.orders || [], labResults: app.state.labResults, staffUpdates: app.state.staffUpdates, operations: app.state.orIcu?.operations || [], icu: app.state.orIcu?.icu || [], oncology: app.state.infectionOncology?.rows || [], stored: billing().stored, invoices: billing().invoices, now: getDemoNow() });
const rowsOf = (record, encounterId) => record.chargeRows?.[encounterId] ?? serviceRows(record, encounterId, context());
const allRows = () => app.records().flatMap(record => record.encounters.flatMap(encounter => rowsOf(record, encounter.id)));
const invoicesOf = (patientId, encounterId) => billing().invoices.filter(item => item.patientId === patientId && item.encounterId === encounterId);
const issued = (patientId, encounterId) => invoicesOf(patientId, encounterId).filter(item => item.status === 'Issued' && item.kind !== 'Advance');
const selected = () => { const record = app.record(), id = app.state.encounterId; return record && id !== 'all' && record.encounters.some(item => item.id === id) ? { record, encounterId: id } : null; };
const unitName = id => recordText(config().orgUnits.find(item => item.id === id)?.label || id || '');
const statusBadge = status => `<span class="badge ${status === 'Issued' ? 'teal' : status === 'Estimate' ? 'neutral' : 'amber'}">${h(t(status))}</span>`;
const latestDebt = patientId => billing().messages.filter(item => item.type === 'debt' && item.patientId === patientId).at(-1);

// Rows whose data changed after an issued invoice: the reason for the warning and a correction.
function changedSince(invoice, record) {
  const delta = rowDelta(invoice.lines, priceRows(invoiceRows(invoice.kind, rowsOf(record, invoice.encounterId), config()), invoice.payer));
  return delta.removed.length || delta.added.length ? delta : null;
}

// ---- Services, invoices and debt of the selected visit, for support staff ----
export function billingBlock() {
  const current = selected();
  if (!current) return '';
  const { record, encounterId } = current, rows = rowsOf(record, encounterId).filter(row => row.status === 'Active');
  const invoices = invoicesOf(record.patient.id, encounterId), debt = latestDebt(record.patient.id);
  const changed = issued(record.patient.id, encounterId).some(item => changedSince(item, record));
  // Roles that record services but do not invoice (physiotherapists) see their services, not prices, invoices or debt.
  if (!canViewBilling(user())) return canRecordService(user()) ? `<div class="chart-billing"><button class="encounter-item" data-bil-open><span class="encounter-heading"><strong>${h(t('Services'))}</strong></span><span class="encounter-dates">${h(t('Record service'))}</span></button></div>` : '';
  return `<div class="chart-billing"><button class="encounter-item" data-bil-open><span class="encounter-heading"><strong>${h(t('Services and billing'))}</strong>${demoBadge()}</span><span class="encounter-dates">${h(t('{count} coded services · {total}', { count: rows.filter(row => row.codes.length).length, total: money(invoiceTotal(rows)) }))} · ${invoices.length ? invoices.map(item => `${h(item.number)} · ${h(t(item.status))}`).join(' / ') : h(t('Not invoiced'))}</span></button>${changed ? `<p class="small or-warning">${h(t('Data changed after invoicing.'))}</p>` : ''}${debt ? `<p class="small">${h(t('Debt check'))}: <span class="badge ${debt.answer.debt.status === 'No debt' ? 'teal' : 'amber'}">${h(t(debt.answer.debt.status))}</span> ${debt.answer.debt.total ? h(money(debt.answer.debt.total)) : ''}</p>` : ''}</div>`;
}

// The chart menu's entry to the same dialog.
export function billingItem() {
  const current = selected();
  if (!current || !canViewBilling(user())) return current && canRecordService(user()) ? menuItem('Record service', 'data-bil-open') : '';
  const changed = issued(current.record.patient.id, current.encounterId).some(item => changedSince(item, current.record));
  return menuItem('Services and billing', 'data-bil-open', { state: changed ? t('Data changed after invoicing.') : '' });
}

function servicesDialog() {
  const { record, encounterId } = selected(), rows = rowsOf(record, encounterId), findings = ruleFindings(rows, config().rules);
  const coder = canCode(user());
  const mapping = row => row.tariffReview ? `<br><span class="badge amber">${h(t('Tariff needs review'))}</span>`
    : row.tariffLabel ? `<br>${h(t('Automatic tariff'))} · ${h(row.tariffLabel)}` : '';
  const origin = row => {
    if (row.origin === 'manual') return [row.id, row.recordedBy, unitName(row.site), row.minutes ? t('{minutes} min', { minutes: row.minutes }) : '', row.study ? t('Clinical study') : '', ...Object.entries(row.data || {}).map(([key, entry]) => `${recordText(key)}: ${entry}`), ...(row.linked || []).map(recordText), row.comment].filter(Boolean).map(h).join(' · ');
    // Both chart and billing-only records carry the generated row ID from serviceRows.
    const prefix = `${record.patient.id}|${encounterId}|or|`;
    const operationId = row.origin === 'auto' && row.source.startsWith('or:') && row.id.startsWith(prefix)
      ? row.id.slice(prefix.length).match(/^([^|]+)\|(?:\d+|ncsp\|[^|]+)$/)?.[1] : '';
    return h(operationId ? t('Operation {id}', { id: operationId }) : t('Generated from the record'))
      + (row.studyId ? ` · ${h(t('Study sponsor'))}: ${h(row.studySponsor)} · ${h(row.studyId)}` : '')
      + (row.orderedBy ? ` · ${h(t('Ordered by {name}', { name: row.orderedBy }))}` : '');
  };
  const table = rows.length ? `<div class="table-scroll"><table class="bil-rows"><thead><tr><th>${h(t('Date'))}</th><th>${h(t('Codes'))}</th><th>${h(t('Service'))}</th><th>${h(t('Quantity'))}</th><th>${h(t('Sum'))}</th><th>${h(t('Source'))}</th><th>${h(t('Checks'))}</th>${coder ? '<th></th>' : ''}</tr></thead><tbody>${rows.toSorted((a, b) => Number(b.origin === 'manual') - Number(a.origin === 'manual')).map(row => `<tr class="${row.status === 'Voided' ? 'bil-voided' : ''}"><td>${h(row.date)}</td><td>${row.codes.length ? h(row.codes.join(', ')) : `<span class="badge amber">${h(t('Uncoded'))}</span>`}</td><td>${r(row.label)}<br><span class="small muted">${h(t(row.kind))}</span></td><td>${row.quantity}</td><td>${h(money(row.amount))}</td><td class="small">${origin(row)}${mapping(row)}${row.serviceOrderId ? `<br>${h(row.serviceOrderId)} · ${r(row.status)}` : ''}${row.status === 'Voided' ? `<br><strong>${h(t('Voided'))}</strong> · ${h(row.serviceOrderId && row.reason === 'Linked procedure order cancelled' ? t('Linked procedure order cancelled') : row.reason)}` : row.recodedServiceId ? `<br>${h(t('Recoded'))} · ${h(row.reason)}` : ''}</td><td>${(findings[row.id] || []).map(item => `<span class="badge ${item.level === 'Warn' ? 'amber' : 'red'}" title="${h(t(item.level))}">${r(item.rule)}</span>`).join(' ')}</td>${coder ? `<td>${row.status === 'Active' ? `<button class="text-button" data-bil-row="recode|${h(row.id)}">${h(t('Recode'))}</button> <button class="text-button" data-bil-row="void|${h(row.id)}">${h(t('Void'))}</button>` : ''}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No services for this encounter yet.'))}</p>`;
  const invoices = invoicesOf(record.patient.id, encounterId);
  const changes = issued(record.patient.id, encounterId).map(item => [item, changedSince(item, record)]).filter(([, delta]) => delta);
  const warning = changes.map(([item, delta]) => `<div class="or-alert">${h(t('The data has changed since invoice {number} was sent: {removed} rows go away and {added} are added. A coder sends the correction.', { number: item.number, removed: delta.removed.length, added: delta.added.length }))}</div>`).join('');
  const actions = [
    canRecordService(user()) || coder ? `<button class="secondary-button" data-bil-record>${h(t('Record service'))}</button>` : '',
    canInitiateInvoice(user()) ? `<button class="secondary-button" data-bil-invoice>${h(t('Start invoice'))}</button><button class="secondary-button" data-bil-plan>${h(t('Planned services (prepaid)'))}</button>` : '',
    canCheckDebt(user()) ? `<button class="secondary-button" data-bil-debt>${h(t('Check debt'))}</button>` : '',
  ].join('');
  const debt = latestDebt(record.patient.id);
  app.openDialog('Services and billing', `<div class="stack" id="bil-services">${app.patientIdentity()}<p class="small muted">${h(t('Services are coded with demo Health Insurance Fund codes from the service catalogue. The billing system is a local demo: messages are sealed for it and answered on this computer.'))}</p>${warning}<div class="row wrap">${actions}</div>${rows.length > 12 ? `<input type="search" id="bil-filter" class="search-input" placeholder="${h(t('Service, code or row ID'))}" aria-label="${h(t('Service, code or row ID'))}"/>` : ''}${table}
    ${canViewBilling(user()) ? `<h3>${h(t('Invoices'))}</h3>${invoices.length ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Invoice number'))}</th><th>${h(t('Kind'))}</th><th>${h(t('Payer'))}</th><th>${h(t('Total'))}</th><th>${h(t('Status'))}</th></tr></thead><tbody>${invoices.map(item => `<tr><td><button class="text-button" data-bil-show="${h(item.id)}">${h(item.number)}</button></td><td>${h(t(item.kind))}</td><td>${r(item.payer.label)}</td><td>${h(money(item.total))}</td><td>${statusBadge(item.status)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No invoices for this encounter.'))}</p>`}
    ${debt ? `<h3>${h(t('Debt information'))}</h3><p>${app.stamp(debt.sentAt)} · ${h(debt.sentBy)} · <span class="badge ${debt.answer.debt.status === 'No debt' ? 'teal' : 'amber'}">${h(t(debt.answer.debt.status))}</span> ${h(money(debt.answer.debt.total))}</p><ul class="small">${[...debt.answer.debt.overdue, ...debt.answer.debt.open].map(item => `<li>${h(item.reference)} · ${h(money(item.amount))} · ${h(t('due {date}', { date: item.dueDate }))}</li>`).join('')}</ul>` : ''}` : ''}${errorBox()}</div>`, undefined, 'Billing (demo)');
}

// ---- Record a performed service ----
function serviceOptions(date) {
  const services = billingChoices(config()).filter(item => (sample || item.id.startsWith('tk-')) && item.kind !== 'Co-payment' && activeOn(item, date));
  return serviceKinds.filter(kind => services.some(item => item.kind === kind)).map(kind => `<optgroup label="${h(t(kind))}">${services.filter(item => item.kind === kind).map(item => `<option value="${h(item.id)}">${r(item.label)} · ${h(listOf(item.codes)[0])}</option>`).join('')}</optgroup>`).join('');
}
function recordDialog() {
  const { record, encounterId } = selected(), coder = canCode(user());
  const sites = config().orgUnits.filter(item => ['Hospital', 'Partner hospital'].includes(item.type));
  app.openDialog('Record service', `<form id="bil-record" class="stack">${app.patientIdentity()}<div class="field-grid">
    ${record.events ? field('Linked procedure order (optional)', searchableSelect('bil-service-order', 'Linked procedure order (optional)', [['', h(t('None'))], ...record.events.filter(event => event.serviceOrderId && event.encounterId === encounterId && event.status !== 'Cancelled').map(event => [event.serviceOrderId, `${r(event.label)} · ${h(event.serviceOrderId)}`])], '')) : ''}
    <label class="field">${h(t('Service'))}<span class="select-wrap"><select data-searchable data-reference="tariff" id="bil-service" aria-label="${h(t('Service'))}">${canRecordService(user()) ? serviceOptions(today()) : ''}${coder ? `<option value="">${h(t('Code without a service in the catalogue'))}</option>` : ''}</select></span></label>
    ${field('Date', `<input type="date" id="bil-date" value="${today()}" max="${today()}" min="${tallinnDate(record.encounters.find(item => item.id === encounterId).start)}" aria-label="${h(t('Date'))}"/>`)}
    ${field('Quantity', '<input type="number" id="bil-quantity" value="1" min="1" max="100" step="1"/>')}
    ${field('Workload (min)', '<input type="number" id="bil-minutes" min="1" max="1440" step="1"/>')}
    ${field('Performed at', searchableSelect('bil-site', 'Performed at', sites.map(item => [item.id, r(item.label)]), user()?.hospitalId && sites.some(item => item.id === user().hospitalId) ? user().hospitalId : sites[0]?.id))}</div>
    <div id="bil-extra"></div><label class="check-row"><input type="checkbox" id="bil-study"/> ${h(t('Clinical study (study price list)'))}</label>
    ${field('Comment', '<input id="bil-comment" maxlength="300" autocomplete="off"/>')}<div id="bil-warnings"></div>${errorBox()}</form>`, footer('bil-record', 'Record service'), 'Billing (demo)');
  recordExtras();
}
// Required data and linked items of the chosen service, or the code fields for a code without a service; then the checks.
function recordExtras() {
  const service = billingService(config(), value('bil-service'));
  const box = app.dialog.querySelector('#bil-extra');
  if (!service) box.innerHTML = `<div class="field-grid">${field('Code', '<input id="bil-code" maxlength="10" autocomplete="off"/>')}${field('Service name', '<input id="bil-label" maxlength="120" autocomplete="off"/>')}${field('Price (€)', `<input ${decimalInput} id="bil-price" min="0"/>`)}</div>`;
  else {
    box.innerHTML = `${listOf(service.required).map((name, index) => field(name, `<input id="bil-data-${index}" data-name="${h(name)}" maxlength="200" required autocomplete="off"/>`)).join('')}${service.linked ? `<p class="small muted">${h(t('Linked materials and medicines'))}: ${listOf(service.linked).map(r).join(', ')}</p>` : ''}${service.resource ? `<p class="small muted">${h(t('Resource'))}: ${r(config().resources.find(item => item.id === service.resource)?.label || service.resource)}</p>` : ''}`;
    const minutes = app.dialog.querySelector('#bil-minutes');
    if (!minutes.value && service.minutes !== '') minutes.value = service.minutes;
  }
  recordWarnings();
}
function recordBody() {
  const { record, encounterId } = selected(), serviceId = value('bil-service'), minutes = value('bil-minutes');
  return { patientId: record.patient.id, encounterId, serviceId, ...(value('bil-service-order') ? { serviceOrderId: value('bil-service-order') } : {}), ...(serviceId ? {} : { code: value('bil-code'), label: value('bil-label'), price: value('bil-price') === '' ? null : decimal(value('bil-price')) }), date: value('bil-date'), quantity: Number(value('bil-quantity')), minutes: minutes === '' ? null : Number(minutes), site: value('bil-site'), study: app.dialog.querySelector('#bil-study').checked, data: Object.fromEntries([...app.dialog.querySelectorAll('[data-name]')].map(input => [input.dataset.name, input.value.trim()])), comment: value('bil-comment') };
}
// The same checks as the API: blocking and warning rules, the treatment volume and an already invoiced encounter.
function recordWarnings() {
  const box = app.dialog.querySelector('#bil-warnings'), body = recordBody(), service = billingChoices(config()).find(item => item.id === body.serviceId);
  if (!box || !service || !body.date) { if (box) box.innerHTML = ''; return; }
  const { record, encounterId } = selected(), coded = codeOn(service, body.date);
  const candidate = { id: 'new', origin: 'manual', encounterId, serviceId: service.id, source: `manual:${service.id}`, kind: service.kind, codes: coded?.codes || [], date: body.date, quantity: body.quantity || 1, status: 'Active' };
  const findings = ruleFindings([...rowsOf(record, encounterId), candidate], config().rules).new || [];
  const volume = volumeExceeded(config().volumes, allRows(), service.kind, body.date, candidate.quantity);
  const blocked = [...findings.filter(item => item.level === 'Block entry').map(item => recordText(item.rule)), ...(volume?.limit === 'Block' ? [t('Planned treatment volume used up: {name}', { name: recordText(volume.label) })] : [])];
  const warnings = [...findings.filter(item => item.level === 'Warn').map(item => recordText(item.rule)), ...(volume && volume.limit !== 'Block' ? [t('Planned treatment volume used up: {name}', { name: recordText(volume.label) })] : []), ...issued(record.patient.id, encounterId).map(item => t('Already invoiced ({number}); a correction will be needed.', { number: item.number }))];
  box.innerHTML = blocked.length ? `<div class="or-alert"><strong>${h(t('Blocked'))}</strong>${blocked.map(item => `<p>${h(item)}</p>`).join('')}</div>`
    : warnings.length ? `<div class="or-alert">${warnings.map(item => `<p>${h(item)}</p>`).join('')}<label class="check-row"><input type="checkbox" id="bil-confirm"/> ${h(t('I have reviewed the warnings'))}</label></div>` : '';
}

function rowDialog(action, id) {
  const { record, encounterId } = selected(), row = rowsOf(record, encounterId).find(item => item.id === id);
  const invoiced = issued(record.patient.id, encounterId).length;
  const services = billingChoices(config()).filter(item => (sample || item.id.startsWith('tk-')) && item.kind !== 'Co-payment' && codeOn(item, row.date));
  app.openDialog(action === 'void' ? 'Void service' : 'Recode service', `<form id="bil-row" class="stack" data-action="${action}" data-id="${h(id)}"><p><strong>${r(row.label)}</strong> · ${h(row.date)} · ${h(row.codes.join(', ') || t('Uncoded'))}</p>${action === 'recode' ? field('New service', searchableSelect('bil-recode', 'New service', services.map(item => [item.id, `${r(item.label)} · ${h(listOf(item.codes).join(', '))}`]), row.serviceId, `data-reference="tariff" data-date="${h(row.date)}"`)) : ''}${field('Reason', '<input id="bil-reason" maxlength="200" required autocomplete="off"/>')}${invoiced ? `<div class="or-alert"><p>${h(t('This encounter has already been invoiced. After the change, send a correction from the invoice.'))}</p><label class="check-row"><input type="checkbox" id="bil-confirm"/> ${h(t('Change anyway'))}</label></div>` : ''}${errorBox()}</form>`, footer('bil-row', action === 'void' ? 'Void service' : 'Recode service'), 'Billing (demo)');
}

// ---- Invoices ----
const payerOptions = () => [...config().payers.map(item => [item.id, `${r(item.label)} · ${h(t(item.type))}`]), ['patient', h(t('Patient (natural person)'))]];
function invoiceDialog() {
  const { record, encounterId } = selected();
  const coverage = record.funding?.[encounterId] ?? billingCoverage(record.patient, record.encounters.find(item => item.id === encounterId), config());
  const funding = coverage.status === 'Insured' ? '' : `
    <p class="small">${h(t('Confirm who pays before sending. Check emergency entitlement, EHIC, S2 or private cover.'))}</p>
    <div id="bil-funding-fields" hidden>
      ${field('Funding basis', select('bil-funding', 'Funding basis', [['', '–'], ...Object.entries(fundingLabels).map(([id, label]) => [id, h(t(label))])], coverage.funding || ''))}
      <label id="bil-reference-field" class="field">${h(t('Document reference'))}<input id="bil-reference" maxlength="40" value="${h(coverage.reference || '')}"/></label>
    </div>`;
  const test = user().admin ? `<label class="check-row"><input type="checkbox" id="bil-test-channel"/>${h(t('Send incomplete-code test (demo)'))}</label>` : '';
  app.openDialog('Start invoice', `<form id="bil-invoice" class="stack">${app.patientIdentity()}
    <p>${h(t('EHIF insurance (demo)'))} · ${h(t('At start of care'))} · <strong>${h(t(coverage.status))}</strong>${coverage.funding ? ` · ${h(t(fundingLabels[coverage.funding]))}` : ''}</p>
    <div class="field-grid">${field('Prepare', select('bil-kind', 'Prepare', [['Invoice', h(t('Invoice'))], ['Estimate', h(t('Estimate (sample calculation)'))], ['Co-payment', h(t('Co-payment invoice to the patient'))]], 'Invoice'))}
    ${field('Payer', searchableSelect('bil-payer', 'Payer', payerOptions(), coverage.payerId))}</div>
    ${funding}${test}<div id="bil-invoice-preview"></div>${errorBox()}</form>`, footer('bil-invoice', 'Send to billing system'), 'Billing (demo)');
  invoicePreview();
}
function invoicePreview() {
  const { record, encounterId } = selected(), kind = value('bil-kind'), payerId = kind === 'Co-payment' ? 'patient' : value('bil-payer');
  app.dialog.querySelector('#bil-payer').closest('.field').hidden = kind === 'Co-payment';
  const test = app.dialog.querySelector('#bil-test-channel');
  if (test) {
    test.closest('label').hidden = kind !== 'Invoice';
    if (kind !== 'Invoice') test.checked = false;
  }
  const funding = app.dialog.querySelector('#bil-funding-fields');
  if (funding) {
    funding.hidden = payerId !== 'payer-hif';
    app.dialog.querySelector('#bil-reference-field').hidden = !['ehic', 's2'].includes(value('bil-funding'));
  }
  const payer = payerId === 'patient' ? { id: 'patient', type: 'Person', discount: 0 } : config().payers.find(item => item.id === payerId);
  const existing = existingInvoice(billing().invoices, record.patient.id, encounterId, kind, payer);
  if (existing) {
    app.dialog.querySelector('button[form="bil-invoice"]').disabled = true;
    const message = existing.status === 'Rejected' ? 'Retry the rejected invoice.' : 'This encounter already has an invoice. Send a correction instead.';
    app.dialog.querySelector('#bil-invoice-preview').innerHTML = `<p class="or-alert">${h(t(message))} <button type="button" class="source-link" data-bil-show="${h(existing.id)}">${h(existing.number)}</button></p>`;
    return;
  }
  const rows = rowsForPayer(rowsOf(record, encounterId), payer), lines = priceRows(invoiceRows(kind, rows, config()), payer);
  app.dialog.querySelector('button[form="bil-invoice"]').disabled = !lines.length;
  if (!lines.length && kind === 'Co-payment' && rows.some(row => row.kind === 'Bed day')) {
    const uninsured = ['Not insured', 'Insurance expired'].includes(insuranceAt(record.patient, record.encounters.find(item => item.id === encounterId)?.start)?.status);
    app.dialog.querySelector('#bil-invoice-preview').innerHTML = `<p class="small">${h(t(uninsured ? 'The patient is not insured, so the bed-day fee does not apply.' : 'No eligible bed days. Check coverage and exemptions before billing.'))}</p>`;
    return;
  }
  const blocked = kind === 'Invoice' ? blocking(ruleFindings(rows, config().rules), 'Block invoice') : [], marks = Object.fromEntries(blocked);
  // Mark the rows that block the invoice with their rule, as in the services table.
  const codes = line => `${h(line.codes.join(', '))}${marks[line.id] ? ' ' + marks[line.id].filter(item => item.level === 'Block invoice').map(item => `<span class="badge red">${r(item.rule)}</span>`).join(' ') : line.codes.length ? '' : `<span class="badge amber">${h(t('Uncoded'))}</span>`}`;
  app.dialog.querySelector('#bil-invoice-preview').innerHTML = `${blocked.length ? `<div class="or-alert">${h(t('Billing rules block this invoice. Correct the marked rows first.'))}</div>` : ''}${lines.length ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Date'))}</th><th>${h(t('Codes'))}</th><th>${h(t('Service'))}</th><th>${h(t('Quantity'))}</th><th>${h(t('Sum'))}</th></tr></thead><tbody>${lines.map(line => `<tr><td>${h(line.date)}</td><td>${codes(line)}</td><td>${r(line.label)}</td><td>${line.quantity}</td><td>${h(money(line.amount))}</td></tr>`).join('')}</tbody></table></div><p class="or-total">${h(t('Total {amount}', { amount: money(invoiceTotal(lines)) }))}${payer?.discount ? ` · ${h(t('{discount}% customer discount', { discount: payer.discount }))}` : ''}</p>` : `<p class="empty">${h(t('There are no service rows to invoice.'))}</p>`}`;
}
function showInvoice(id) {
  const item = billing().invoices.find(entry => entry.id === id), message = billing().messages.find(entry => entry.id === item.messageId);
  const coder = canCreditInvoice(user()) && item.status === 'Issued' && item.kind !== 'Credit note'
    && (item.kind !== 'Advance' || openAdvances(billing().invoices, item.patientId, item.encounterId).at(-1)?.id === item.id);
  const details = [['Kind', t(item.kind)], ['Payer', `${recordText(item.payer.label)} · ${t(item.payer.type)}${item.payer.code ? ' · ' + item.payer.code : ''}`], ['Status', t(item.status)], ...(item.provider ? [['Legal service provider', `${recordText(item.provider.label)} / ${item.provider.providerCode}`]] : []), ['Total', money(item.total)], ...(item.dueDate ? [['Due date', item.dueDate]] : []), ...(item.servicePeriod ? [['Service period', `${item.servicePeriod.from} – ${item.servicePeriod.to}`]] : []), ...(item.advances?.length ? [['Advance invoices', item.advances.map(entry => `${entry.number} (${money(entry.total)})`).join(', ')]] : []), ...(item.credits ? [['Credits', item.credits]] : []), ...(item.replaces ? [['Replaces', item.replaces]] : []), ...(item.creditNote ? [['Credit note', item.creditNote]] : []), ...(item.replacedBy ? [['Replaced by', item.replacedBy]] : []), ...(item.reason ? [['Reason', item.reason]] : []), ['Sent', `${item.by} · ${app.stamp(item.at)}`]];
  if (item.payer.funding) details.push(['Funding basis', t(fundingLabels[item.payer.funding])]);
  if (item.payer.documentReference) details.push(['Document reference', item.payer.documentReference]);
  const lines = `<div class="table-scroll"><table><thead><tr><th>${h(t('Date'))}</th><th>${h(t('Codes'))}</th><th>${h(t('Service'))}</th><th>${h(t('Quantity'))}</th><th>${h(t('Unit price'))}</th><th>${h(t('Sum'))}</th></tr></thead><tbody>${item.lines.map(line => `<tr><td>${h(line.date)}</td><td>${h(line.codes.join(', '))}</td><td>${r(line.label)}</td><td>${line.quantity}</td><td>${h(money(line.unitPrice ?? line.price ?? 0))}</td><td>${h(money(line.amount))}</td></tr>`).join('')}</tbody></table></div>`;
  const sealed = message?.sealed ? `<details class="bil-message"><summary>${h(t('Message to the billing system'))} · ${h(message.id)}</summary><p class="small muted">${h(t('Sealed for the billing system key {key} ({algorithm}), {bytes} bytes.', { key: message.sealed.keyId, algorithm: message.sealed.algorithm, bytes: message.sealed.bytes }))}</p><pre>${h(JSON.stringify(message.message, null, 2))}</pre></details>` : '';
  const retry = canRetryInvoice(user()) && item.status === 'Rejected';
  const form = coder || retry ? `<form id="${retry ? 'bil-retry' : 'bil-change'}" class="stack" data-id="${h(item.id)}">${item.rejectionReason ? `<p class="feedback warning">${r(item.rejectionReason)}</p>` : ''}${field('Reason for the change', '<input id="bil-change-reason" maxlength="200" required autocomplete="off"/>')}</form>` : '';
  const buttons = `${coder ? `<button type="submit" form="bil-change" class="secondary-button" data-bil-step="cancel">${h(t('Cancel with a credit note'))}</button><button type="submit" form="bil-change" class="primary-button" data-bil-step="correct">${h(t('Send correction'))}</button>` : ''}`;
  const attempts = (item.attempts || [item.messageId]).map(id => billing().messages.find(message => message.id === id)).filter(Boolean);
  app.openDialog(item.number, `<dl class="source-details">${details.map(([label, text]) => `<dt>${h(t(label))}</dt><dd>${h(text)}</dd>`).join('')}</dl>${lines}${sealed}<ul class="small">${attempts.map(message => `<li>${h(message.id)} · ${app.stamp(message.sentAt)} · ${r(message.answer.status)}${message.answer.reason ? ': ' + r(message.answer.reason) : ''}</li>`).join('')}</ul>${form}${errorBox()}`, buttons + (retry ? `<button type="submit" form="bil-retry" class="primary-button">${h(t('Retry corrected invoice'))}</button>` : ''), 'Billing (demo)');
}

// ---- Prepaid plan ----
function planDialog() {
  const { record, encounterId } = selected(), plan = billing().plans.find(item => item.id === `${record.patient.id}|${encounterId}`);
  const services = billingChoices(config()).filter(item => (sample || item.id.startsWith('tk-') || plan?.items.some(row => row.serviceId === item.id)) && item.kind !== 'Co-payment' && activeOn(item, today()));
  const row = (item, index) => `<tr data-plan-row="${index}" ${item?.rowId ? `data-row-id="${h(item.rowId)}"` : ''}><td>${searchableSelect(`bil-plan-service-${index}`, 'Service', [['', '–'], ...services.map(entry => [entry.id, `${r(entry.label)} · ${h(listOf(entry.codes)[0])}`])], item?.serviceId, 'data-reference="tariff"')}</td><td><input type="number" id="bil-plan-quantity-${index}" aria-label="${h(t('Quantity'))}" value="${item?.quantity ?? 1}" min="1" max="100" step="1"/></td></tr>`;
  const advances = billing().invoices.filter(item => item.patientId === record.patient.id && item.encounterId === encounterId && item.kind === 'Advance');
  app.openDialog('Planned services (prepaid)', `<form id="bil-plan" class="stack" data-version="${plan?.version || 0}">${app.patientIdentity()}<p class="small muted">${h(t('Plan the services of a prepaid customer. Each advance invoice covers what changed since the previous one: minus rows for removed or changed services and plus rows for new ones. Empty a row to remove it.'))}</p>${field('Payer', searchableSelect('bil-plan-payer', 'Payer', payerOptions(), plan?.payerId || 'payer-northwind'))}<div class="table-scroll"><table><thead><tr><th>${h(t('Service'))}</th><th>${h(t('Quantity'))}</th></tr></thead><tbody>${[...(plan?.rows || []), null, null].map(row).join('')}</tbody></table></div>
    ${advances.length ? `<h3>${h(t('Advance invoices'))}</h3><ul class="small">${advances.map(item => `<li><button type="button" class="text-button" data-bil-show="${h(item.id)}">${h(item.number)}</button> · ${app.stamp(item.at)} · ${h(money(item.total))}</li>`).join('')}</ul>` : ''}${errorBox()}</form>`,
  footer('bil-plan', 'Save plan', plan?.rows.length || plan?.advanced.length ? `<button class="secondary-button" data-bil-advance>${h(t('Request advance invoice'))}</button>` : ''), 'Billing (demo)');
}

// ---- Administration: Billing (demo) ----
export function renderBillingAdmin() {
  const invoices = billing().invoices.toReversed(), patientName = id => app.records().find(item => item.patient.id === id)?.patient.name || id;
  const volumes = volumeReport(config().volumes, allRows(), billing().invoices);
  const messages = billing().messages.toReversed();
  return `<section class="panel"><div class="panel-header spread"><div><h2>${h(t('Treatment volumes'))} ${demoBadge()}</h2><p>${h(t('Planned volumes per service kind and month, the services provided so far and how much of them is billed. A used-up volume warns or blocks new services (and outpatient bookings for visits).'))}</p></div><button class="secondary-button" data-adm-edit="volumes">${icon('edit')}${h(t('Edit volumes'))}</button></div><div class="table-scroll"><table><thead><tr><th>${h(t('Name'))}</th><th>${h(t('Service kind'))}</th><th>${h(t('Month (YYYY-MM)'))}</th><th>${h(t('Planned volume'))}</th><th>${h(t('Provided'))}</th><th>${h(t('Billed'))}</th><th>${h(t('Not billed'))}</th><th>${h(t('Status'))}</th><th>${h(t('Limit'))}</th></tr></thead><tbody>${volumes.map(item => `<tr><td>${r(item.label)}</td><td>${h(t(item.kind))}</td><td>${h(item.period)}</td><td>${item.planned}</td><td>${item.used}</td><td>${item.billed}</td><td>${item.unbilled}</td><td><span class="badge ${item.state === 'Within plan' ? 'teal' : 'amber'}">${h(t(item.state))}</span></td><td>${h(t(item.limit))}</td></tr>`).join('')}</tbody></table></div></section>
    <section class="panel"><div class="panel-header spread"><div><h2>${h(t('Invoices'))} ${demoBadge()}</h2><p>${h(t('Invoices, estimates, co-payment, advance invoices and credit notes from every encounter.'))}</p></div><button class="secondary-button" data-adm-edit="payers">${icon('edit')}${h(t('Edit customers and payers'))}</button></div>${invoices.length ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Invoice number'))}</th><th>${h(t('Kind'))}</th><th>${h(t('Patient'))}</th><th>${h(t('Payer'))}</th><th>${h(t('Total'))}</th><th>${h(t('Status'))}</th></tr></thead><tbody>${invoices.map(item => `<tr><td><button class="text-button" data-bil-show="${h(item.id)}">${h(item.number)}</button></td><td>${h(t(item.kind))}</td><td>${h(patientName(item.patientId))} · ${h(item.encounterId)}</td><td>${r(item.payer.label)}</td><td>${h(money(item.total))}</td><td>${statusBadge(item.status)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No invoices yet. Start one from a patient’s chart: select an encounter and open Services and billing.'))}</p>`}</section>
    <section class="panel"><div class="panel-header"><div><h2>${h(t('Billing system interface log'))} ${demoBadge()}</h2><p>${h(t('Every message is sealed for the billing system (RSA-OAEP and AES-256-GCM) and answered by the local stand-in; nothing leaves this computer.'))}</p></div></div>${messages.length ? `<div class="table-scroll"><table><thead><tr><th>${h(t('Message'))}</th><th>${h(t('Type'))}</th><th>${h(t('Sent'))}</th><th>${h(t('Patient'))}</th><th>${h(t('Answer'))}</th></tr></thead><tbody>${messages.map(item => `<tr><td>${h(item.id)}</td><td>${h(t(item.type))}</td><td>${h(item.sentBy)} · ${app.stamp(item.sentAt)}</td><td>${h(patientName(item.patientId))}</td><td>${h(t(item.answer.status))}${item.answer.number ? ' · ' + h(item.answer.number) : ''}${item.answer.debt ? ' · ' + h(t(item.answer.debt.status)) : ''}</td></tr>`).join('')}</tbody></table></div>` : `<p class="empty">${h(t('No messages yet.'))}</p>`}</section>`;
}

export function installBillingView(context) {
  app = context;
  const click = event => {
    const target = event.target.closest('[data-bil-open], [data-bil-record], [data-bil-row], [data-bil-invoice], [data-bil-show], [data-bil-plan], [data-bil-advance], [data-bil-debt]');
    if (!target) return;
    const { dataset } = target;
    if (target.hasAttribute('data-bil-open')) return servicesDialog();
    if (target.hasAttribute('data-bil-record')) return recordDialog();
    if (dataset.bilRow) { const [action, id] = dataset.bilRow.split(/\|(.*)/s); return rowDialog(action, id); }
    if (target.hasAttribute('data-bil-invoice')) return invoiceDialog();
    if (dataset.bilShow) return showInvoice(dataset.bilShow);
    if (target.hasAttribute('data-bil-plan')) return planDialog();
    if (target.hasAttribute('data-bil-advance')) {
      const { record, encounterId } = selected(), plan = billing().plans.find(item => item.id === `${record.patient.id}|${encounterId}`);
      return app.saveChange('billing/advance', { patientId: record.patient.id, encounterId, expectedVersion: plan.version }, 'Advance invoice received.', { errorId: 'dialog-error', afterSave: planDialog });
    }
    if (target.hasAttribute('data-bil-debt')) return app.saveChange(`billing/debt/${encodeURIComponent(app.record().patient.id)}`, {}, 'Debt information received.', { errorId: 'dialog-error', afterSave: servicesDialog });
  };
  app.root.addEventListener('click', click);
  app.dialog.addEventListener('click', click);
  app.dialog.addEventListener('input', event => {
    if (event.target.id !== 'bil-filter') return;
    const search = event.target.value.trim().toLowerCase();
    for (const row of app.dialog.querySelectorAll('.bil-rows tbody tr')) {
      row.hidden = !row.textContent.toLowerCase().includes(search);
    }
  });
  app.dialog.addEventListener('change', event => {
    const id = event.target.id || '';
    if (id === 'bil-service') { app.dialog.querySelector('#bil-minutes').value = ''; recordExtras(); }
    else if (event.target.closest('#bil-record') && id !== 'bil-confirm') recordWarnings();
    if (id === 'bil-kind' || id === 'bil-payer' || id === 'bil-funding') invoicePreview();
  });
  app.dialog.addEventListener('submit', event => {
    const form = event.target;
    if (!/^bil-/.test(form.id || '')) return;
    event.preventDefault();
    const confirm = app.dialog.querySelector('#bil-confirm')?.checked === true;
    if (form.id === 'bil-record') return app.saveChange('billing/services', { ...recordBody(), confirm }, 'Service recorded.', { errorId: 'dialog-error', afterSave: servicesDialog });
    if (form.id === 'bil-row') return app.saveChange(`billing/services/${encodeURIComponent(form.dataset.id)}/${form.dataset.action}`, { ...(form.dataset.action === 'recode' ? { serviceId: value('bil-recode') } : {}), reason: value('bil-reason'), confirm }, form.dataset.action === 'void' ? 'Service voided.' : 'Service recoded.', { errorId: 'dialog-error', afterSave: servicesDialog });
    if (form.id === 'bil-invoice') {
      const { record, encounterId } = selected(), kind = value('bil-kind');
      const body = { patientId: record.patient.id, encounterId, kind };
      if (kind !== 'Co-payment') body.payerId = value('bil-payer');
      if (body.payerId === 'payer-hif' && app.dialog.querySelector('#bil-funding')) {
        body.funding = value('bil-funding');
        if (['ehic', 's2'].includes(body.funding)) body.documentReference = value('bil-reference');
      }
      if (app.dialog.querySelector('#bil-test-channel')?.checked) body.testChannel = true;
      return app.saveChange('billing/invoices', body, kind === 'Estimate' ? 'Estimate received.' : 'Invoice issued by the billing system (demo).', { errorId: 'dialog-error', afterSave: servicesDialog });
    }
    if (form.id === 'bil-change') { const item = billing().invoices.find(entry => entry.id === form.dataset.id), step = event.submitter?.dataset.bilStep || 'correct'; return app.saveChange(`billing/invoices/${item.id}/${step}`, { reason: value('bil-change-reason'), expectedVersion: item.version }, step === 'cancel' ? 'Invoice cancelled with a credit note.' : 'Correction sent: credit note and new invoice issued.', { errorId: 'dialog-error' }); }
    if (form.id === 'bil-retry') { const item = billing().invoices.find(entry => entry.id === form.dataset.id); return app.saveChange(`billing/invoices/${item.id}/retry`, { reason: value('bil-change-reason'), expectedVersion: item.version }, 'Invoice retry recorded.', { errorId: 'dialog-error', afterSave: () => showInvoice(item.id) }); }
    if (form.id === 'bil-plan') {
      const { record, encounterId } = selected();
      const rows = [...form.querySelectorAll('[data-plan-row]')].map(row => ({ ...(row.dataset.rowId ? { rowId: row.dataset.rowId } : {}), serviceId: row.querySelector('select').value, quantity: Number(row.querySelector('input[type=number]').value) })).filter(item => item.serviceId);
      return app.saveChange('billing/plans', { patientId: record.patient.id, encounterId, payerId: value('bil-plan-payer'), rows, expectedVersion: Number(form.dataset.version) }, 'Plan saved.', { errorId: 'dialog-error', afterSave: planDialog });
    }
  });
}
