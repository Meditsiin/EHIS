import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createBilling } from '../server/ehr-billing.mjs';
import { demoNow, patientRecords } from '../ehr/model.js';
import { seedOperations } from '../ehr/or-icu.js';
import { seedAdminConfig } from '../ehr/admin.js';
import { serviceRows, ruleFindings, copayRows, priceRows, invoiceTotal, rowDelta, volumeReport, volumeExceeded, debtStatus } from '../ehr/billing.js';
import { installBillingView } from '../ehr/billing-view.js';
import { inLanguage } from '../ehr/i18n.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';
const config = seedAdminConfig;

test('billing review identifies the operation behind each same-day anaesthesia charge', () => {
  const encounterId = 'operations', at = '2026-09-13T07:00:00Z';
  const record = { patient: { id: maya }, events: [], medications: [],
    encounters: [{ id: encounterId, status: 'Completed', start: at, type: 'Outpatient' }] };
  const operations = ['OP-000101', 'OP-000102'].map(id => ({
    id, patientId: maya, encounterId,
    services: [
      { code: '', label: 'Uncoded procedure', at },
      { code: '7201', label: 'Anaesthesia', at },
      { code: '7301', label: 'Recovery', at },
    ],
  }));
  const reviewConfig = { ...config, services: config.services.filter(service => service.source !== 'or:*') };
  const rows = serviceRows(record, encounterId, { config: reviewConfig, operations });
  // Render the billing-only input, which supplies charge rows without the operation records.
  record.chargeRows = { [encounterId]: rows };
  let click, html;
  installBillingView({
    root: { addEventListener(type, handler) { if (type === 'click') click = handler; } },
    dialog: { addEventListener() {} },
    state: { encounterId, currentUser: { admin: true }, admin: { config } },
    record: () => record,
    patientIdentity: () => '',
    openDialog: (_title, body) => { html = body; },
  });
  for (const [language, operation, warning] of [
    ['en', 'Operation', 'Same service twice on one day'],
    ['et', 'Operatsioon', 'Sama teenus kaks korda ühel päeval'],
  ]) {
    inLanguage(language, () => click({ target: { closest: () => ({ dataset: {}, hasAttribute: key => key === 'data-bil-open' }) } }));
    const tableRows = html.match(/<tr class="[^"]*">.*?<\/tr>/g);
    const anaesthesia = tableRows.filter(row => row.includes('<td>7201</td>'));
    assert.equal(anaesthesia.length, 2);
    assert.ok(anaesthesia[0].includes(`${operation} OP-000101`));
    assert.ok(anaesthesia[1].includes(`${operation} OP-000102`));
    assert.ok(anaesthesia.some(row => row.includes(warning)));
    for (const { id } of operations) {
      const related = tableRows.filter(row => row.includes(`${operation} ${id}`));
      assert.equal(related.length, 3);
      assert.ok(related.some(row => row.includes('<td>7301</td>')));
      assert.ok(related.some(row => row.includes('<span class="badge amber">')));
    }
  }
});

test('partial laboratory billing retains only released analytes when pending work is cancelled', () => {
  const at = '2026-12-04T08:00:00Z', orderId = 'DEMO-PARTIAL-GAS';
  const order = { id: orderId, patientId: maya, encounterId: 'lab', status: 'ordered',
    testIds: ['ph', 'ph', 'pco2', 'po2'], material: 'Arterial blood', scheduledAt: at };
  const record = { patient: { id: maya }, events: [{ id: 'legacy-link', orderId, encounterId: 'lab',
    type: 'laboratory', time: at, label: 'Blood gas' }], medications: [],
    encounters: [{ id: 'lab', status: 'Completed', start: at, type: 'Outpatient', labOnly: true }] };
  const report = { orderId, patientId: maya, status: 'Released', values: { ph: 7.3, crp: 9 },
    pending: ['pco2'], notDone: ['po2'], material: 'Venous blood', collectedAt: at };
  const bill = (status, labResults) => serviceRows(record, 'lab', { config, orders: [{ ...order, status }], labResults });
  const [performed] = bill('ordered', [report]);
  assert.deepEqual(bill('ordered', [report]).map(row => [row.source, row.tariffKey]), [['lab:ph', 'lab:2746-6']]);
  const cancelled = { ...report, status: 'Amended', pending: undefined, cancelledAnalyses: { ids: ['pco2'] } };
  assert.deepEqual(bill('cancelled', [cancelled]), [performed]);
  assert.deepEqual(bill('cancelled', [{ ...report, status: 'Draft' }, { ...report, patientId: leo }]), []);
});

test('the billing clerk retains the performed lab charge after bulk order cancellation', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as(), lab = await app.as('demo-anneli'), clerk = await app.as('demo-billing');
    const order = await doctor('/orders', 'POST', { patientId: maya, panelId: 'renal', timing: 'now', priority: 'urgent' });
    assert.equal(order.status, 200);
    const orderId = order.data.orders.at(-1).id, id = `order:${maya}:${orderId}`;
    const work = { id, patientId: maya, role: 'laboratory' };
    assert.equal((await doctor('/staff', 'POST', { ...work, status: 'Collected' })).status, 200);
    assert.equal((await lab('/staff', 'POST', { ...work, status: 'Specimen received' }, 'laboratory')).status, 200);
    const release = await lab(`/lab-results/${encodeURIComponent(id)}/release`, 'POST',
      { patientId: maya, expectedVersion: 0, values: { sodium: 138 }, pending: ['potassium'], notDone: ['urea'] }, 'laboratory');
    assert.equal(release.status, 200);
    const charges = async () => {
      const { status, data } = await clerk(`/workspace?patient=${maya}`);
      assert.equal(status, 200);
      assert.equal(data.labResults, undefined);
      return data.records.find(record => record.patient.id === maya).chargeRows.current
        .filter(row => row.id.includes(`|lab|${orderId}|`)).map(row => row.id);
    };
    const expected = [`${maya}|current|lab|${orderId}|sodium`];
    assert.deepEqual(await charges(), expected);
    const discharge = await doctor(`/patients/${maya}/encounters/current/discharge`, 'POST',
      { time: demoNow, destination: 'Deceased', confirmWarnings: true });
    assert.equal(discharge.status, 200, JSON.stringify(discharge.data.error));
    assert.equal(discharge.data.orders.find(item => item.id === orderId).status, 'cancelled');
    assert.deepEqual(await charges(), expected);
  } finally { await app.close(); }
});

test('provider transfers link cases, retain provider attribution and bill the transfer day only at the receiver', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const command = { providerId: 'lakeside', ward: 'Ward 4B', bed: '12', responsibleUserId: 'demo-andres', reason: 'Transfer to partner legal provider for continuing care' };
    assert.equal((await nurse(`/patients/${maya}/encounters/current/provider-transfer`, 'POST', command)).status, 403);
    assert.equal((await doctor(`/patients/${maya}/encounters/current/provider-transfer`, 'POST', { ...command, providerId: 'central' })).status, 400);
    let response = await doctor(`/patients/${maya}/encounters/current/provider-transfer`, 'POST', command);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    let record = response.data.records.find(record => record.patient.id === maya), old = record.encounters.find(item => item.id === 'current'), next = record.encounters.find(item => item.id === old.providerTransferOut.encounterId);
    assert.equal(old.providerId, 'central'); assert.equal(old.status, 'Completed'); assert.equal(next.providerId, 'lakeside'); assert.equal(next.providerTransferIn.encounterId, old.id);
    const exported = await doctor(`/fhir/Encounter?patient=${maya}`);
    assert.equal(exported.data.entry.find(item => item.resource.id.endsWith(next.id)).resource.serviceProvider.identifier.value, 'DEMO-LAKESIDE');
    const management = await doctor('/reports/patients', 'POST', { from: '2026-12-01', to: '2026-12-31', diagnosis: '', mine: false, ward: '', aggregateOnly: false });
    assert.equal(management.data.rows.find(row => row.encounterId === old.id).readmittedWithin30Days, false, 'A linked transfer is not a readmission');
    const context = { config: response.data.admin.config, orders: response.data.orders };
    const beforeRows = serviceRows(record, old.id, context), afterRows = serviceRows(record, next.id, context);
    assert.ok(beforeRows.every(row => row.providerId === 'central')); assert.ok(afterRows.every(row => row.providerId === 'lakeside'));
    assert.ok(!beforeRows.some(row => row.kind === 'Bed day' && row.date === '2026-12-04'));
    assert.equal(afterRows.filter(row => row.kind === 'Bed day' && row.date === '2026-12-04').length, 1);
    const invoice = await doctor('/billing/invoices', 'POST', { patientId: maya, encounterId: next.id, kind: 'Invoice', payerId: 'payer-hif' });
    assert.equal(invoice.status, 200, JSON.stringify(invoice.data));
    assert.equal(invoice.data.billing.invoices.at(-1).provider.providerCode, 'DEMO-LAKESIDE');
    assert.equal((await doctor(`/patients/${maya}/encounters/${next.id}/provider-transfer`, 'POST', { ...command, providerId: 'central' })).status, 409, 'An already invoiced day must be credited before a second provider charges it');
    const issued = invoice.data.billing.invoices.at(-1);
    assert.equal((await doctor(`/billing/invoices/${issued.id}/cancel`, 'POST', { expectedVersion: issued.version, reason: 'Credit before same-day provider transfer' })).status, 200);
    response = await doctor(`/patients/${maya}/encounters/${next.id}/provider-transfer`, 'POST', { ...command, providerId: 'central' });
    assert.equal(response.status, 200, JSON.stringify(response.data)); record = response.data.records.find(record => record.patient.id === maya);
    assert.equal(serviceRows(record, next.id, context).filter(row => row.kind === 'Bed day').length, 0, 'A transfer-in and transfer-out on the same day does not duplicate that day');
    assert.equal((await doctor(`/patients/${maya}/encounters/current/provider-transfer`, 'POST', command)).status, 409);
  } finally { await app.close(); }
});

test('an emergency visit continues as a linked inpatient stay at the other provider', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    let response = await doctor('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown Partner', sex: 'Male', age: 60 }, expected: false, complaint: 'Dyspnoea', arrivalMode: 'Ambulance', time: '2026-12-04T07:00:00.000Z' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const record = response.data.records.at(-1), visit = record.encounters.find(item => item.type === 'Emergency');
    response = await doctor(`/patients/${record.patient.id}/encounters/${visit.id}/provider-transfer`, 'POST', { providerId: 'lakeside', ward: 'Ward 4B', bed: null, responsibleUserId: 'demo-andres', reason: 'Admission at the partner hospital' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const after = response.data.records.find(item => item.patient.id === record.patient.id), old = after.encounters.find(item => item.id === visit.id), next = after.encounters.find(item => item.id === old.providerTransferOut.encounterId);
    assert.equal(old.status, 'Completed'); assert.equal(next.type, 'Inpatient'); assert.equal(next.providerId, 'lakeside'); assert.equal(next.providerTransferIn.encounterId, visit.id);
  } finally { await app.close(); }
});

test('an incomplete-code demo invoice retains rejection and retries under the same invoice ID with a linked acknowledgement', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const body = { patientId: leo, encounterId: 'current', kind: 'Invoice', payerId: 'payer-hif', testChannel: true };
    assert.equal((await nurse('/billing/invoices', 'POST', body)).status, 403);
    let response = await doctor('/billing/invoices', 'POST', body);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const rejected = response.data.billing.invoices.at(-1);
    assert.equal(rejected.status, 'Rejected'); assert.match(rejected.rejectionReason, /service code/); assert.equal(rejected.attempts.length, 1); assert.deepEqual(rejected.lines[0].codes, []);
    assert.equal((await doctor('/billing/invoices', 'POST', { ...body, testChannel: false })).status, 409);
    response = await doctor(`/billing/invoices/${rejected.id}/retry`, 'POST', { expectedVersion: 1, reason: 'Corrected missing service code against the configured catalogue' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const accepted = response.data.billing.invoices.find(item => item.id === rejected.id);
    assert.equal(accepted.status, 'Issued'); assert.equal(accepted.attempts.length, 2); assert.ok(accepted.lines.every(line => line.codes.length)); assert.notEqual(accepted.messageId, rejected.messageId);
    assert.equal(response.data.billing.invoices.length, 1);
    assert.equal(response.data.billing.messages.find(item => item.id === accepted.messageId).message.invoiceId, accepted.id);
    assert.equal((await doctor(`/billing/invoices/${rejected.id}/retry`, 'POST', { expectedVersion: 1, reason: 'Stale double click' })).status, 409);
    assert.equal((await doctor(`/billing/invoices/${rejected.id}/retry`, 'POST', { expectedVersion: 2, reason: 'Already accepted' })).status, 409);
  } finally { await app.close(); }
});

test('every service kind is generated with demo codes; rules, co-payments, prices, deltas, volumes and debt', () => {
  const record = patientRecords.find(item => item.patient.id === maya);
  const rows = serviceRows(record, 'previous', { config, operations: seedOperations });
  assert.deepEqual([...new Set(rows.map(row => row.kind))], ['Bed day', 'Imaging', 'Procedure', 'Operation', 'Medicine']);
  assert.ok(rows.every(row => row.codes.length), 'every generated row has a code');
  assert.deepEqual(rows.filter(row => row.kind === 'Bed day').map(row => row.date), ['2026-09-11', '2026-09-12', '2026-09-13'], 'one bed day per calendar date, not the discharge day');
  assert.deepEqual(rows.find(row => row.label === 'Gastroscopy').codes, ['7520', 'UJD02'], 'a service can carry several codes');
  assert.deepEqual(rows.filter(row => row.kind === 'Operation').map(row => row.codes[0]), ['7105', '7201', '7301'], 'operation codes stay as generated');
  const visit = serviceRows(record, 'visit-july', { config });
  assert.deepEqual(visit.map(row => [row.kind, row.codes[0], row.amount]), [['Visit', '3002', 31.5]]);
  assert.deepEqual(serviceRows(patientRecords.find(item => item.patient.id === nora), 'current', { config }), [], 'a scheduled visit has no services yet');

  // A stored override voids or recodes a generated row by its stable id.
  const bed = rows[0];
  const overridden = serviceRows(record, 'previous', { config, operations: seedOperations, stored: [{ id: bed.id, origin: 'override', status: 'Active', recodedServiceId: 'bed-day-icu', version: 1 }, { id: rows[1].id, origin: 'override', status: 'Voided', reason: 'Duplicate', version: 1 }] });
  assert.deepEqual([overridden[0].codes, overridden[0].amount, overridden[1].status], [['2061'], 980, 'Voided']);

  const duplicate = { ...visit[0], id: 'x' }, uncoded = { ...visit[0], id: 'y', codes: [], serviceId: null, source: 'visit:Home' };
  const findings = ruleFindings([visit[0], duplicate, uncoded], config.rules);
  assert.deepEqual(findings.x, [{ rule: 'Same service twice on one day', level: 'Warn' }]);
  assert.ok(findings.y.some(item => item.level === 'Block invoice'));

  const copay = copayRows([...rows, ...visit], config);
  assert.deepEqual(copay.map(row => [row.codes[0], row.amount]), [['OM01', 5], ['OM01', 5], ['OM01', 5], ['OM02', 5]]);
  const lines = priceRows(visit, { type: 'Organisation', discount: 10 });
  assert.deepEqual([lines[0].amount, invoiceTotal(lines)], [28.35, 28.35]);
  const delta = rowDelta(lines, [{ ...lines[0], quantity: 2, amount: 56.7 }]);
  assert.deepEqual([delta.removed[0].amount, delta.added[0].amount], [-28.35, 56.7]);

  const report = volumeReport([{ id: 'v', label: 'Visits', kind: 'Visit', period: '2026-07', planned: 1, limit: 'Block' }], visit, [{ kind: 'Invoice', status: 'Issued', lines }]);
  assert.deepEqual([report[0].used, report[0].billed, report[0].state], [1, 1, 'Used up']);
  assert.equal(volumeExceeded([{ kind: 'Visit', period: '2026-07', planned: 1, limit: 'Block' }], visit, 'Visit', '2026-07-31').limit, 'Block');
  assert.equal(volumeExceeded([{ kind: 'Visit', period: '2026-07', planned: 1, limit: 'Monitor only' }], visit, 'Visit', '2026-07-31'), null);

  assert.equal(debtStatus(patientRecords.find(item => item.patient.id === leo).patient).status, 'Overdue debt');
  assert.equal(debtStatus(record.patient).status, 'No debt');
});

test('services, invoices, corrections, advance invoices, debt queries and volume limits through the mock billing system', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jamie = await app.as('demo-jaana'), kai = await app.as('demo-kai');
    const service = { patientId: maya, encounterId: 'current', serviceId: 'proc-wound', date: '2026-12-04', quantity: 1, minutes: 25, site: 'central', study: false, data: { 'Wound location': 'Left shin', 'Dressing used': 'Foam' }, comment: '' };
    assert.equal((await kai('/billing/services', 'POST', service)).status, 403);
    assert.equal((await jamie('/billing/services', 'POST', { ...service, data: {} })).status, 400, 'required data');
    assert.equal((await jamie('/billing/services', 'POST', { ...service, date: '2026-12-05' })).status, 400, 'not in the future');
    let response = await jamie('/billing/services', 'POST', service);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const [row] = response.data.billing.stored;
    assert.deepEqual([row.codes, row.price, row.minutes, row.site, row.orderedRole, row.linked], [['3110'], 15.8, 25, 'central', 'nurse', ['Dressing pack, sterile']]);
    response = await jamie('/billing/services', 'POST', service);
    assert.equal(response.data.code, 'service_warnings', 'the duplicate rule warns');
    assert.equal((await jamie('/billing/services', 'POST', { ...service, confirm: true })).status, 200);
    // Clinical study price instead of the general price.
    response = await jamie('/billing/services', 'POST', { ...service, serviceId: 'lab-other', data: {}, study: true, confirm: true });
    assert.equal(response.data.billing.stored.at(-1).price, 1.9);
    // A coder can enter a code without a catalogued service (late entry); clinicians cannot.
    const lateEntry = { patientId: maya, encounterId: 'current', serviceId: '', code: '66300', label: 'Coagulation screen (late entry)', price: 6.4, date: '2026-12-03', quantity: 1, minutes: null, site: 'lakeside', study: false, data: {}, comment: 'Performed at the partner hospital' };
    assert.equal((await jamie('/billing/services', 'POST', lateEntry)).status, 403);
    assert.equal((await alex('/billing/services', 'POST', lateEntry)).status, 200);

    // Invoicing: estimate, then the Health Insurance Fund invoice through the sealed message.
    assert.equal((await kai('/billing/invoices', 'POST', { patientId: maya, encounterId: 'current', kind: 'Invoice', payerId: 'payer-hif' })).status, 403);
    response = await jamie('/billing/invoices', 'POST', { patientId: maya, encounterId: 'current', kind: 'Estimate', payerId: 'payer-hif' });
    assert.equal(response.data.billing.invoices[0].status, 'Estimate');
    response = await jamie('/billing/invoices', 'POST', { patientId: maya, encounterId: 'current', kind: 'Invoice', payerId: 'payer-hif' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const invoice = response.data.billing.invoices.find(item => item.kind === 'Invoice');
    assert.match(invoice.number, /^ARV-DEMO-\d{6}$/);
    assert.deepEqual(invoice.servicePeriod, { from: '2026-11-09', to: '2026-12-04' });
    assert.ok(invoice.lines.some(line => line.kind === 'Bed day') && invoice.lines.some(line => line.codes[0] === '66300'));
    assert.equal((await jamie('/workspace')).data.billing.messages.length, 0, 'message bodies are for administrators');
    const messages = (await alex('/workspace')).data.billing.messages;
    const sent = messages.find(item => item.id === invoice.messageId);
    assert.deepEqual([sent.message.patient.personalCode, sent.message.payer.label, sent.message.patient.minor, sent.sealed.algorithm], ['99000002048', 'Health Insurance Fund (demo)', false, 'RSA-OAEP-256 + AES-256-GCM']);
    assert.ok(sent.sealed.bytes > 500);
    assert.equal((await jamie('/billing/invoices', 'POST', { patientId: maya, encounterId: 'current', kind: 'Invoice', payerId: 'payer-hif' })).status, 409, 'one invoice per encounter');

    // Changing invoiced data warns; the coder then corrects: credit note plus a new invoice number.
    response = await jamie('/billing/services', 'POST', { ...service, date: '2026-12-03', confirm: false });
    assert.equal(response.data.code, 'invoiced');
    const bed = (await alex('/workspace')).data.billing;
    const bedRowId = `${maya}|current|bed|2026-12-02`;
    assert.equal((await jamie(`/billing/services/${encodeURIComponent(bedRowId)}/void`, 'POST', { reason: 'Day case', confirm: true })).status, 403);
    assert.equal((await alex(`/billing/services/${encodeURIComponent(bedRowId)}/void`, 'POST', { reason: 'Day case' })).data.code, 'invoiced');
    response = await alex(`/billing/services/${encodeURIComponent(bedRowId)}/void`, 'POST', { reason: 'Arrived after midnight', confirm: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.ok(bed.stored.length < response.data.billing.stored.length);
    const rules = [...config.rules, { id: 'rule-bed-limit', label: 'One day', check: 'More than the limit per encounter', kind: 'Bed day', limit: 1, level: 'Block invoice' }];
    assert.equal((await alex('/admin/catalogues/rules', 'POST', { items: rules, expectedVersion: 0 })).status, 200);
    const correct = () => alex(`/billing/invoices/${invoice.id}/correct`, 'POST', { reason: 'Bed day voided', expectedVersion: 1 });
    assert.equal((await correct()).data.code, 'rule_blocked');
    assert.equal((await alex('/workspace')).data.billing.messages.length, bed.messages.length, 'No credit was sent');
    assert.equal((await alex('/admin/catalogues/rules', 'POST', { items: config.rules, expectedVersion: 1 })).status, 200);
    response = await correct();
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const all = response.data.billing.invoices;
    const old = all.find(item => item.id === invoice.id), credit = all.find(item => item.kind === 'Credit note'), replacement = all.find(item => item.replaces === invoice.number);
    assert.equal(old.status, 'Credited');
    assert.equal(credit.total, -invoice.total);
    assert.equal(replacement.total, Math.round((invoice.total - 128.4) * 100) / 100);
    const change = response.data.billing.messages.find(item => item.type === 'change');
    assert.deepEqual(change.message.changes.removed.map(line => line.id), [bedRowId]);
    assert.equal((await alex(`/billing/invoices/${invoice.id}/correct`, 'POST', { reason: 'again', expectedVersion: 2 })).status, 409);
    response = await alex(`/billing/invoices/${replacement.id}/cancel`, 'POST', { reason: 'Billed to the wrong payer', expectedVersion: 1 });
    assert.equal(response.data.billing.invoices.find(item => item.id === replacement.id).status, 'Cancelled');

    // Co-payment invoice to the patient: bed-day fees per calendar date and the debt query sees it as open.
    response = await jamie('/billing/invoices', 'POST', { patientId: maya, encounterId: 'current', kind: 'Co-payment' });
    const copay = response.data.billing.invoices.find(item => item.kind === 'Co-payment');
    assert.deepEqual([copay.payer.type, copay.lines.length, copay.total], ['Person', 10, 50], 'The long stay reaches the ten-day co-payment cap');
    response = await jamie(`/billing/debt/${maya}`, 'POST', {});
    assert.equal(response.data.billing.messages.at(-1).answer.debt.status, 'Open invoices');
    response = await jamie(`/billing/debt/${leo}`, 'POST', {});
    assert.equal(response.data.billing.messages.at(-1).answer.debt.total, 35);
    assert.equal((await kai(`/billing/debt/${leo}`, 'POST', {})).status, 403);

    // Legal entity payer with a discount; then a prepaid plan with repeated advance invoices as plus/minus rows.
    response = await jamie('/billing/invoices', 'POST', { patientId: maya, encounterId: 'visit-july', kind: 'Invoice', payerId: 'payer-harbour' });
    assert.equal(response.data.billing.invoices.at(-1).total, 28.35);
    const plan = { patientId: nora, encounterId: 'current', payerId: 'payer-northwind' };
    await jamie(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    response = await jamie('/billing/plans', 'POST', { ...plan, rows: [{ serviceId: 'img-mri', quantity: 1 }, { serviceId: 'visit-outpatient', quantity: 2 }], expectedVersion: 0 });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await jamie('/billing/advance', 'POST', { patientId: nora, encounterId: 'current', expectedVersion: 1 });
    assert.equal(response.data.billing.invoices.at(-1).total, 252.7);
    assert.equal((await jamie('/billing/advance', 'POST', { patientId: nora, encounterId: 'current', expectedVersion: 2 })).status, 409, 'nothing changed');
    const saved = response.data.billing.plans[0], first = response.data.billing.invoices.at(-1);
    response = await jamie('/billing/plans', 'POST', { ...plan, rows: [{ rowId: 'P2', serviceId: 'visit-outpatient', quantity: 1 }, { serviceId: 'img-ct', quantity: 1 }], expectedVersion: saved.version });
    response = await jamie('/billing/advance', 'POST', { patientId: nora, encounterId: 'current', expectedVersion: saved.version + 1 });
    const second = response.data.billing.invoices.at(-1);
    assert.deepEqual(second.lines.map(line => [line.id, line.amount]), [['plan|P1', -189.7], ['plan|P2', -63], ['plan|P2', 31.5], ['plan|P3', 112.3]]);

    await alex(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    const changeAdvance = (item, action) => alex(`/billing/invoices/${item.id}/${action}`, 'POST', { reason: 'Plan adjusted', expectedVersion: item.version });
    assert.equal((await changeAdvance(first, 'cancel')).status, 409);
    assert.equal((await changeAdvance(second, 'correct')).status, 400, 'Identical signed changes cannot be invoiced twice');
    response = await jamie('/billing/plans', 'POST', { ...plan, rows: [{ rowId: 'P2', serviceId: 'visit-outpatient', quantity: 3 }], expectedVersion: 4 });
    assert.equal(response.status, 200);
    response = await changeAdvance(second, 'correct');
    assert.equal(response.status, 200, response.data.error);
    const corrected = response.data.billing.invoices.at(-1);
    assert.equal(corrected.total, -158.2);
    assert.equal(invoiceTotal(response.data.billing.plans[0].advanced), 94.5);
    assert.equal((await jamie('/billing/advance', 'POST', { patientId: nora, encounterId: 'current', expectedVersion: 6 })).status, 409);
    response = await changeAdvance(corrected, 'cancel');
    assert.equal(response.status, 200);
    assert.equal(invoiceTotal(response.data.billing.plans[0].advanced), first.total);
    response = await jamie('/billing/advance', 'POST', { patientId: nora, encounterId: 'current', expectedVersion: 7 });
    assert.equal(response.data.billing.invoices.at(-1).total, corrected.total);
    await jamie('/billing/plans', 'POST', { ...plan, rows: [], expectedVersion: 8 });
    response = await jamie('/billing/advance', 'POST', { patientId: nora, encounterId: 'current', expectedVersion: 9 });
    assert.equal(response.data.billing.invoices.at(-1).total, -94.5);

    // A used-up visit volume with the Block limit stops outpatient booking that month.
    const volumes = (await alex('/workspace')).data.admin.config.volumes.map(item => item.id === 'vol-visits' ? { ...item, planned: 0 } : item);
    await alex('/admin/catalogues/volumes', 'POST', { items: volumes, expectedVersion: 0 });
    response = await jamie('/appointments', 'POST', { patientId: maya, templateId: 'x', start: '2026-12-10T09:00:00+02:00', visitType: 'Outpatient', priority: 'Routine', reason: 'Control' });
    assert.equal(response.data.code, 'volume_blocked');

    response = await alex('/reset', 'POST', { reason: 'Test reset' });
    assert.deepEqual([response.data.billing.stored.length, response.data.billing.invoices.length, response.data.billing.plans.length], [0, 0, 0]);
  } finally { await app.close(); }
});

test('bed days follow historical ICU transfers for active and completed stays', () => {
  const record = patientRecords.find(item => item.patient.id === maya);
  for (const status of ['Active', 'Completed']) {
    const stay = { ...record.encounters.find(item => item.id === 'current'), status, end: '2026-12-04T10:00Z' };
    const rows = serviceRows({ ...record, encounters: [stay] }, stay.id, { config, now: stay.end });
    assert.deepEqual(rows.filter(row => row.source === 'bedday:ICU').map(row => row.date), ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20']);
    assert.equal(rows.filter(row => row.kind === 'Bed day' && row.date === '2026-11-21').length, 1);
  }
});

test('psychiatric ward days bill the psychiatry bed day and keep the patient bed-day fee during involuntary treatment', () => {
  const record = patientRecords.find(item => item.patient.id === maya);
  const stay = { id: 'psy-stay', type: 'Inpatient', status: 'Completed', location: 'Internal medicine · Ward 4B', start: '2026-11-01T09:00:00+02:00', end: '2026-11-04T12:00:00+02:00' };
  const moved = { ...record, encounters: [stay], events: [{ id: 'move', encounterId: stay.id, type: 'encounter', time: '2026-11-02T15:00:00+02:00', wardFrom: 'Ward 4B', wardTo: 'Psychiatric ward' }],
    specialties: [{ id: 'inv', kind: 'involuntary', status: 'Active', encounterId: stay.id, values: { start: '2026-11-02T15:00:00+02:00' } }] };
  const rows = serviceRows(moved, stay.id, { config });
  assert.deepEqual(rows.filter(row => row.kind === 'Bed day').map(row => [row.date, row.serviceId]), [['2026-11-01', 'bed-day'], ['2026-11-02', 'bed-day-psych'], ['2026-11-03', 'bed-day-psych']]);
  assert.deepEqual(copayRows(rows, config).map(row => [row.date, row.amount]), [['2026-11-01', 5], ['2026-11-02', 5], ['2026-11-03', 5]]);
});

test('booking counts active visits including manual and voided rows without advancing the clock', () => {
  const db = new PostgresDatabase(':memory:');
  try {
    const billing = createBilling(db, { currentTime: () => assert.fail('Read-only checks must not allocate timestamps'), fail: (status, message, data) => { throw Error(data.code); } });
    const check = (snapshot, start = '2026-12-10T09:00Z') => billing.mutate('POST', '/appointments', { start }, null, null, snapshot);
    assert.equal(check({ admin: { config } }, '2027-01-15T09:00Z'), null, 'No matching limit needs no workspace data');
    const start = '2026-11-30T22:30Z';
    const visit = { id: 'visit', start, type: 'Outpatient', status: 'Completed' };
    const record = { patient: { id: maya }, events: [], medications: [], encounters: [visit, { ...visit, id: 'lab', labOnly: true }, { ...visit, id: 'future', status: 'Scheduled' }] };
    const volumes = [{ period: '2026-12', kind: 'Visit', planned: 2, limit: 'Block' }];
    const stored = [];
    const snapshot = { admin: { config: { ...config, volumes } }, outpatient: { appointments: [{ status: 'Booked', start }] }, records: [record], billing: { stored }, orIcu: {}, infectionOncology: {} };
    assert.throws(() => check(snapshot), /volume_blocked/);
    stored.push({ id: maya + '|visit|visit', origin: 'override', patientId: maya, encounterId: 'visit', status: 'Voided' });
    assert.equal(check(snapshot), null);
    stored.push({ id: 'manual', origin: 'manual', patientId: maya, encounterId: 'visit', status: 'Active', kind: 'Visit', date: '2026-12-01', quantity: 2, price: 2 });
    assert.throws(() => check(snapshot), /volume_blocked/);
  } finally { db.close(); }
});
