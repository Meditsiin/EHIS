// R10 billing rules shared by the browser and the API: coded service rows for every service kind (visits, bed days, lab
// tests, imaging, procedures, operations, medicines and manual entries), billing verification rules, co-payments,
// invoice rows and deltas, prepaid plans, treatment-volume monitoring and demo debt information. The billing system
// itself is a local mock in server/ehr-billing.mjs; nothing leaves the machine.
import { allows } from './permissions.js';
import { tariffLinks } from './catalogue-data.js';
import { resultLoinc, orderCodes } from './lab-mappings.js';
import { releasedStatuses } from './lab-results.js';
import { billingService } from './demo-catalogues.js';
import { getDemoNow, tallinnDate, addDays, tests, panels, orderTestIds } from './model.js';
import { wardTimeline, hostDepartment } from './wards.js';
import { ageOn } from './adt.js';
import { insuranceAt } from './patient-case.js';
import { studies } from './specialties.js';
import { serviceFor, codeOn, listOf, activeOn, seedAdminConfig } from './admin.js';

const fail = (status, message, details) => { throw Object.assign(new Error(message), { status, details }); };
const round = value => Math.round(value * 100) / 100;

// ---- Roles ----
export const canRecordService = user => allows(user, 'recordService');
export const canViewBilling = user => user?.admin === true || allows(user, 'viewBilling');
const billingRight = (user, permission) => user?.admin === true || (canViewBilling(user) && allows(user, permission));
export const canInitiateInvoice = user => billingRight(user, 'issueInvoice');
export const canCode = user => billingRight(user, 'codeServices');
export const canCheckDebt = user => billingRight(user, 'checkDebt');
export const canRetryInvoice = user => billingRight(user, 'retryInvoice');
export const canCreditInvoice = user => billingRight(user, 'creditInvoice');

// The quoted ward tariff and the patient's capped accommodation fee are separate.
export const copayBedDayLimit = 10;
export const fundingLabels = {
  urgent: 'Uninsured emergency care confirmed',
  ehic: 'Necessary care with verified EHIC or replacement certificate',
  s2: 'Planned care with verified S2 authorisation',
};

export function billingCoverage(patient, encounter, config) {
  const status = insuranceAt(patient, encounter.start)?.status || 'Insurance unknown';
  const date = tallinnDate(encounter.start);
  const policies = (patient.otherInsurance || []).filter(item => !item.validUntil || item.validUntil >= date);
  const insurer = config.payers?.find(payer => payer.type === 'Insurer' && payer.id !== 'payer-hif' &&
    policies.some(item => item.insurer.trim().toLowerCase() === payer.label.trim().toLowerCase()));
  // SIM17: a valid EHIC bills the Health Insurance Fund with the card number as the document reference.
  const ehic = status !== 'Insured' && policies.find(item => item.kind === 'EHIC');
  if (ehic) return { status, payerId: 'payer-hif', funding: 'ehic', reference: ehic.policy };
  return { status, payerId: status === 'Insured' ? 'payer-hif' : insurer?.id || 'patient' };
}

function coveredStay(record, encounter, invoices) {
  const invoice = invoices.find(item => item.patientId === record.patient.id && item.encounterId === encounter.id &&
    item.kind === 'Invoice' && item.status === 'Issued' && !sponsorPayer(item.payer));
  if (invoice?.payer.funding === 'urgent') return false;
  if (['ehic', 's2'].includes(invoice?.payer.funding)) return true;
  return insuranceAt(record.patient, encounter.start)?.status === 'Insured';
}

const imagingKind = event => event.modality || (/ultrasound|echocardiograph/i.test(event.label) ? 'Ultrasound' : /\bCT\b|computed/i.test(event.label) ? 'CT' : /\bMRI?\b|magnetic/i.test(event.label) ? 'MRI' : /radiograph|x-ray/i.test(event.label) ? 'Radiograph' : 'Other');
const kindOf = source => ({ visit: 'Visit', bedday: 'Bed day', lab: 'Lab test', imaging: 'Imaging', procedure: 'Procedure', medicine: 'Medicine', or: 'Operation', copay: 'Co-payment' })[source.split(':')[0]];

// The same keys drive the server invoice and the small set of links restored in the browser.
export function labBillingItems(order) {
  const ids = new Set(orderTestIds(order)), items = [];
  for (const [panelId, code] of [['fbcdiff', '57021-8'], ['fbc', '58410-2']]) {
    const panel = panels.find(item => item.id === panelId), key = 'lab:' + code;
    if (!panel.testIds.every(id => ids.has(id))) continue;
    items.push({ id: panelId, label: panel.label, key });
    for (const id of panel.testIds) ids.delete(id);
  }
  if (ids.has('ret') && ids.has('retpct')) {
    items.push({ id: 'ret', label: tests.ret.label, key: 'lab:ELHR-98' });
    ids.delete('ret');
    ids.delete('retpct');
  }
  // An eGFR calculated from this sample has no separate assay charge.
  if (ids.has('creatinine')) ids.delete('egfr');
  for (const id of ids) items.push({ id, label: tests[id]?.label || id, key: 'lab:' + (resultLoinc(id, order.material) || orderCodes[id] || tests[id]?.elhr || id) });
  return order.studyId ? items.map(({ id, label }) => ({ id, label })) : items;
}

// The price billing would code for one test or panel ordered alone. No estimate when a coder is needed.
export function labTestPrice(id, config, date) {
  const testIds = id.startsWith('panel:') ? panels.find(panel => panel.id === id.slice(6))?.testIds : [id];
  if (!testIds?.length) return null;
  let total = 0;
  for (const item of labBillingItems({ testIds })) {
    const row = codeRow({ origin: 'auto', source: 'lab:' + item.id, tariffKey: item.key, date }, config);
    if (!row.codes.length) return null;
    total += row.price;
  }
  return round(total);
}

export function eventTariffKey(event) {
  if (event.type === 'procedure' && event.serviceId) return 'procedure:' + event.serviceId;
  if (event.type !== 'imaging' || !event.studyId) return;
  const national = event.studyId.startsWith('tehik-');
  const count = event.acquisitionCount;
  if (Number.isInteger(count) && count > 0) {
    if (event.modality === 'MRI') {
      const band = count <= 3 ? 0 : count <= 5 ? 1 : count <= 7 ? 2 : 3;
      const key = 'imaging:mr:' + event.fieldStrength + ':' + band;
      return tariffLinks.has(key) ? key : 'imaging:review';
    }
    if (event.modality === 'Radiograph') {
      const key = 'imaging:' + (national ? event.studyId : 'xr:' + event.region) + ':' + Math.min(count, 3);
      return tariffLinks.has(key) ? key : 'imaging:review';
    }
  }
  if (national) return 'imaging:' + event.studyId;
  const modality = event.studyId.slice('imaging-'.length);
  if (!['ct', 'us', 'nm', 'mr', 'xr'].includes(modality)) return;
  const key = 'imaging:' + modality + ':' + (event.exam || event.region) +
    (modality === 'ct' && typeof event.contrast === 'boolean' ? event.contrast ? ':contrast' : ':native' : '');
  return tariffLinks.has(key) ? key : 'imaging:review';
}

// Older cases can contain an NCSP note without a generated primary service.
// Keep missing charges visible in billing without fabricating operating-room codes.
export function unlinkedOperations(op) {
  if (op.status !== 'Completed' || !op.completedAt) return [];
  const recorded = new Set((op.services || []).map(item => item.ncsp));
  const primary = op.note?.primary || op.ncsp;
  // A further surgeon's signed note (combined operation) brings its own codes.
  const candidates = new Set([...(op.note?.secondary || []), ...(op.surgeonNotes || []).filter(note => note.signedAt).flatMap(note => [note.primary, ...note.secondary])]);
  if (!op.hif && primary) candidates.add(primary);
  return [...candidates].filter(code => !recorded.has(code) && tariffLinks.has('ncsp:' + code));
}

// Explicit local contracts take precedence over demo mappings. Seed prices are placeholders.
function configuredRate(services, row) {
  const exact = services.filter(item => !item.source.endsWith(':*'));
  const local = serviceFor(exact, row.tariffKey, row.date) || serviceFor(exact, row.source, row.date);
  if (!local) return null;
  const seed = seedAdminConfig.services.find(item => item.id === local.service.id);
  return seed && seed.source === local.service.source && seed.codes === local.service.codes && seed.price === local.price && !local.service.history?.length ? null : local;
}

// Codes a row from the service catalogue on the row's date. Manual rows keep the codes and price stored when they were
// entered, operation rows keep the code the operating room generated; a coder's recode applies the chosen service.
export function codeRow(row, config) {
  const services = config.services || [];
  if (row.origin === 'manual' && !row.recodedServiceId && !(row.serviceOrderId && row.serviceId)) return row;
  const explicit = row.recodedServiceId || row.tariffId || (row.serviceOrderId ? row.serviceId : null);
  const linked = !explicit && row.origin === 'auto' && tariffLinks.has(row.tariffKey);
  const local = linked && configuredRate(services, row);
  const automatic = linked && !local;
  const chosenId = explicit || (automatic && tariffLinks.get(row.tariffKey));
  const chosen = chosenId ? billingService(config, chosenId) : null;
  const rate = chosen && codeOn(chosen, row.date);
  const coded = chosenId || automatic ? (rate ? { service: chosen, ...rate } : null) : local || serviceFor(services, row.source, row.date);
  const codes = row.fixedCodes && !chosenId && !automatic && !local ? row.fixedCodes : coded?.codes || [];
  const price = coded ? (row.study && coded.service.studyPrice !== '' ? coded.service.studyPrice : coded.price) : 0;
  return { ...row, ...(automatic ? { tariffId: chosenId || null, tariffReview: !coded, tariffLabel: chosen?.label || '' } : {}),
    serviceId: coded?.service.id || null, kind: coded?.service.kind || kindOf(row.source), label: automatic ? row.label : chosen ? chosen.label : row.fixedCodes || !coded || coded.service.source.endsWith(':*') ? row.label : coded.service.label, codes, price };
}

const billable = encounter => !['Cancelled', 'Scheduled'].includes(encounter.status);
export const billableVisit = encounter => billable(encounter) && encounter.type !== 'Inpatient' && !encounter.labOnly;

// Every coded service of one encounter, generated from the record on the same triggers each time, plus manual entries.
// Row ids are stable, so a coder's void or recode (a stored override) and an invoice can refer to them.
export function serviceRows(record, encounterId, { config, orders = [], labResults = [], staffUpdates = [], operations = [], icu = [], oncology = [], stored = [], invoices = [], now = getDemoNow() }) {
  const encounter = record.encounters.find(item => item.id === encounterId);
  if (!encounter) return [];
  const patientId = record.patient.id, rows = [];
  const add = (key, source, at, label, more = {}) => rows.push({ id: `${patientId}|${encounterId}|${key}`, patientId, encounterId, providerId: encounter.providerId || 'central', source, at, date: tallinnDate(at), label, quantity: 1, origin: 'auto', status: 'Active', ...more });
  if (billable(encounter)) {
    if (encounter.type === 'Inpatient') {
      const first = tallinnDate(encounter.start), end = encounter.status === 'Active' ? tallinnDate(now) : addDays(tallinnDate(encounter.end), -1);
      // Charge the last ward occupied on each Tallinn calendar date, once per date.
      const timeline = wardTimeline(record, encounter).map(move => ({ ...move, date: tallinnDate(move.time) }));
      const maternity = timeline.some(move => move.ward?.split(' · ').some(unit => ['Delivery unit', 'Postnatal ward'].includes(unit))) ||
        record.specialties?.some(item => item.encounterId === encounterId && item.status !== 'Entered in error' && ['pregnancy', 'labour', 'birth', 'postnatal'].includes(item.kind));
      const covered = !maternity && coveredStay(record, encounter, invoices);
      let index = 0;
      for (let day = first; day <= (end < first && !encounter.providerTransferOut ? first : end); day = addDays(day, 1)) {
        while (timeline[index + 1]?.date <= day) index++;
        const units = timeline[index].ward?.split(' · ') || [], icuDay = units.includes('ICU');
        const age = record.patient.dob ? ageOn(record.patient.dob, day) : record.patient.age;
        // The ward's department picks a department tariff (bedday:psychiatry); without one the general bed day applies.
        // The patient bed-day fee applies on involuntary psychiatric days too (the Health Insurance Act exempts none).
        const department = units.map(hostDepartment).find(Boolean)?.id || 'ward';
        add(`bed|${day}`, icuDay ? 'bedday:ICU' : `bedday:${department}`, `${day}T10:00:00Z`, 'Bed day', { bedFee: covered && !icuDay && age >= 18 });
      }
    // A lab-only visit bills its tests, not a consultation.
    } else if (billableVisit(encounter)) { const remote = encounter.type === 'Outpatient' && (encounter.label === 'Virtual visit' || (record.specialties || []).some(item => item.kind === 'telemedicine' && item.encounterId === encounterId)); add('visit', remote ? 'visit:Virtual' : `visit:${encounter.type}`, encounter.start, remote ? 'Virtual visit (demo)' : `${encounter.type} visit`); }
    const labOrders = orders.filter(item => item.patientId === patientId && item.encounterId === encounterId);
    const labOrderIds = new Set(labOrders.map(item => item.id));
    const reports = new Map(labResults.filter(item => item.patientId === patientId && item.orderId && releasedStatuses.includes(item.status)).map(item => [item.orderId, item]));
    for (const order of labOrders) {
      const report = reports.get(order.id), cancelled = /cancel/i.test(order.status || '');
      // Released values remain billable when cancelling the unfinished part of the order.
      if (cancelled && !report) continue;
      const values = report?.values || report?.qualitative;
      const testIds = values ? orderTestIds(order).filter(id => Object.hasOwn(values, id) && values[id] !== 'Not done') : orderTestIds(order);
      const collectedAt = staffUpdates.find(item => item.id === `order:${patientId}:${order.id}` && item.role === 'laboratory')?.collectedAt;
      for (const { id, label, key } of labBillingItems({ ...order, testIds, material: report?.material ?? order.material })) add(`lab|${order.id}|${id}`, `lab:${id}`, report?.collectedAt || collectedAt || order.collectedAt || order.scheduledAt || order.createdAt, label, { tariffKey: key, ...(order.studyId ? { study: true, studyId: order.studyId, studySponsor: order.studySponsor, sponsorPayerId: order.sponsorPayerId } : {}), orderedBy: order.requestedBy || '', orderedRole: order.requesterRole || '', orderedUnit: order.requesterUnit || '' });
    }
    for (const event of record.events.filter(item => item.encounterId === encounterId)) {
      if (event.type === 'laboratory' && !labOrderIds.has(event.orderId) && !/cancel/i.test(event.status || '')) add(`ev|${event.id}`, 'lab:*', event.time, event.label);
      if (event.type === 'imaging' && event.status === 'Done') add(`ev|${event.id}`, `imaging:${imagingKind(event)}`, event.performedAt || event.time, event.label, { tariffKey: eventTariffKey(event) });
      if (event.type === 'procedure' && event.status === 'Done' && !event.operationId && !stored.some(row => row.serviceOrderId && row.serviceOrderId === event.serviceOrderId)) add(`ev|${event.id}`, event.serviceId ? 'procedure:' + event.serviceId : 'procedure:*', event.doneAt || event.time, event.label, event.tariffId ? { tariffId: event.tariffId } : { tariffKey: eventTariffKey(event) });
    }
    for (const op of operations.filter(item => item.patientId === patientId && item.encounterId === encounterId)) {
      (op.services || []).forEach((item, index) => add(`or|${op.id}|${index}`, `or:${item.code}`, item.at, item.label, { ...(item.code ? { fixedCodes: [item.code] } : {}), ...(item.tariffKey ? { tariffKey: item.tariffKey } : {}), ...(op.serviceId === 'tk-' + item.code ? { tariffId: op.serviceId } : {}) }));
      for (const code of unlinkedOperations(op)) {
        add(`or|${op.id}|ncsp|${code}`, 'or:' + code, op.completedAt, op.label + ' · ' + code, { tariffKey: 'ncsp:' + code });
      }
    }
    for (const entry of icu.filter(item => item.kind === 'tiss' && item.patientId === patientId && (item.encounterId ? item.encounterId === encounterId : item.date >= tallinnDate(encounter.start) && item.date <= tallinnDate(encounter.end || now)))) {
      add(`tiss|${entry.date}`, `procedure:tiss-${entry.level}`, `${entry.date}T10:00:00Z`, `Intensive care, TISS class ${entry.level} (demo)`, { scoreId: entry.id, scoreTotal: entry.total });
    }
    for (const board of oncology.filter(item => item.type === 'board' && item.patientId === patientId && item.encounterId === encounterId)) {
      for (const fraction of board.fractionsDelivered || []) add(`rt|${board.id}|${fraction.number}`, 'radiotherapy:fraction', fraction.at, 'Radiotherapy fraction (demo)', { fixedCodes: ['7501'], diagnosisCode: fraction.diagnosisCode, orderedBy: fraction.by });
    }
    const inStay = at => Date.parse(at) >= Date.parse(encounter.start) && Date.parse(at) <= Date.parse(encounter.end || now);
    for (const medication of record.medications.filter(item => (item.encounterId ? item.encounterId === encounterId : inStay(item.start)) && !/^Home medication/i.test(item.indication || '') && item.status !== 'Entered in error')) {
      add(`med|${medication.id}`, `medicine:${medication.drugId}`, medication.start, medication.name);
    }
  }
  const manual = stored.filter(item => item.origin === 'manual' && item.patientId === patientId && item.encounterId === encounterId).map(row => {
    if (!row.serviceOrderId || row.status === 'Voided') return row;
    const event = record.events.find(event => event.serviceOrderId === row.serviceOrderId);
    return { ...row, status: event?.status === 'Done' ? 'Active' : event?.status === 'Cancelled' ? 'Voided' : 'Pending performance', ...(event?.status === 'Cancelled' ? { reason: 'Linked procedure order cancelled' } : {}), ...(event?.status === 'Done' ? { date: tallinnDate(event.doneAt || event.time) } : {}) };
  });
  return [...rows, ...manual].map(row => {
    const override = row.origin === 'auto' ? stored.find(item => item.id === row.id) : null;
    const merged = override ? { ...row, status: override.status, reason: override.reason, recodedServiceId: override.recodedServiceId || null, version: override.version, changedBy: override.changedBy, changedAt: override.changedAt } : row;
    const coded = codeRow(merged, config);
    return { ...coded, providerId: encounter.providerId || 'central', amount: round(coded.price * coded.quantity) };
  });
}

// ---- Billing verification rules ----
// Findings per row id: which configured rule a row breaks and at which level (warn, block entry, block invoice).
export function ruleFindings(rows, rules = []) {
  const active = rows.filter(row => row.status === 'Active'), findings = {};
  const note = (row, rule) => (findings[row.id] ||= []).push({ rule: rule.label, level: rule.level });
  for (const rule of rules) {
    const applies = row => rule.kind === 'Any' || row.kind === rule.kind;
    // Catch-all services (one code for every medicine, say) count as the same service only for the same item.
    const key = row => row.ruleKey || `${row.serviceId || row.source}|${row.label}`;
    for (const row of active.filter(applies)) {
      if (rule.check === 'Uncoded service' && !row.codes.length) note(row, rule);
      if (rule.check === 'Duplicate on the same day' && row.kind !== 'Bed day' && active.some(other => other !== row && other.encounterId === row.encounterId && key(other) === key(row) && other.date === row.date)) note(row, rule);
      if (rule.check === 'More than the limit per encounter' && rule.limit !== '' && active.filter(other => other.encounterId === row.encounterId && key(other) === key(row)).reduce((sum, other) => sum + other.quantity, 0) > rule.limit) note(row, rule);
    }
  }
  return findings;
}
export const blocking = (findings, level) => Object.entries(findings).filter(([, list]) => list.some(item => item.level === level));

// ---- Co-payments, prices and invoice rows ----
// Patient co-payment rows: a bed-day fee per calendar date (at most ten per stay) and a fee per outpatient visit.
export function copayRows(rows, config) {
  const active = rows.filter(row => row.status === 'Active');
  const beds = active.filter(row => row.kind === 'Bed day' && row.bedFee && row.source !== 'bedday:ICU' && row.serviceId !== 'bed-day-icu')
    .toSorted((a, b) => a.date.localeCompare(b.date)).slice(0, copayBedDayLimit);
  const visits = active.filter(row => row.kind === 'Visit' && row.source === 'visit:Outpatient');
  return [...beds.map(row => ({ row, source: 'copay:bedday', label: 'Bed-day fee' })), ...visits.map(row => ({ row, source: 'copay:visit', label: 'Visit fee' }))].map(({ row, source, label }) => {
    const coded = codeRow({ ...row, id: `${row.id}|copay`, source, label, origin: 'auto', fixedCodes: null, recodedServiceId: null, study: false }, config);
    if (source === 'copay:bedday') return { ...coded, quantity: 1, price: Math.min(5, coded.price), amount: Math.min(5, coded.price) };
    return { ...coded, amount: round(coded.price * coded.quantity) };
  });
}

// Invoice lines for a payer: an organisation's discount lowers each line; insurers and persons pay the listed price.
export const sponsorPayer = payer => studies.some(study => study.payerId === payer?.id);
export function existingInvoice(invoices, patientId, encounterId, kind, payer) {
  if (!['Invoice', 'Co-payment'].includes(kind)) return;
  return invoices.find(item => item.patientId === patientId && item.encounterId === encounterId &&
    item.kind === kind && ['Issued', 'Rejected'].includes(item.status) &&
    (kind === 'Co-payment' || item.payer.id === payer.id || (!sponsorPayer(item.payer) && !sponsorPayer(payer))));
}
export const rowsForPayer = (rows, payer) => rows.filter(row => sponsorPayer(payer) ? row.sponsorPayerId === payer.id : !row.sponsorPayerId);
export function priceRows(rows, payer) {
  const discount = payer?.type === 'Organisation' ? payer.discount || 0 : 0;
  return rowsForPayer(rows, payer).filter(row => row.status === 'Active').map(row => ({ id: row.id, date: row.date, kind: row.kind, providerId: row.providerId, ...(row.studyId ? { studyId: row.studyId, studySponsor: row.studySponsor } : {}), codes: row.codes, label: row.label, quantity: row.quantity, ...(row.diagnosisCode ? { diagnosisCode: row.diagnosisCode } : {}), unitPrice: row.price, discount, amount: round(row.amount * (1 - discount / 100)) }));
}
export const invoiceTotal = lines => round(lines.reduce((sum, line) => sum + line.amount, 0));

// Rows that go away (minus rows) and rows that are added, compared by stable row id, so the billing system can decide.
export function rowDelta(before, after) {
  const same = (a, b) => a.quantity === b.quantity && a.amount === b.amount && a.codes.join() === b.codes.join();
  return {
    removed: before.filter(row => !after.some(other => other.id === row.id && same(row, other))).map(row => ({ ...row, quantity: -row.quantity, amount: -row.amount })),
    added: after.filter(row => !before.some(other => other.id === row.id && same(row, other))),
  };
}

// Each advance is a signed change to the preceding plan. Only the last change can be replaced in isolation.
export function openAdvances(invoices, patientId, encounterId) {
  return invoices.filter(item => item.patientId === patientId && item.encounterId === encounterId && item.kind === 'Advance' && item.status === 'Issued');
}

// The rows an invoice of a kind is built from.
export function invoiceRows(kind, rows, config, plan = []) {
  if (kind === 'Co-payment') return copayRows(rows, config);
  if (kind === 'Advance') return plannedRows(plan, config);
  return rows.filter(row => row.kind !== 'Co-payment');
}

// Planned services of a prepaid customer, priced like performed ones on the planned date.
export function plannedRows(plan, config, date = tallinnDate(getDemoNow())) {
  return plan.map(item => {
    const service = billingService(config, item.serviceId), coded = service && codeOn(service, date);
    return { id: `plan|${item.rowId}`, date, kind: service?.kind || 'Procedure', codes: coded?.codes || [], label: service?.label || item.serviceId, quantity: item.quantity, price: coded?.price || 0, amount: round((coded?.price || 0) * item.quantity), status: 'Active' };
  });
}
export function checkPlan(input, config) {
  if (!Array.isArray(input) || input.length > 30) fail(400, 'Plan up to 30 services.');
  const ids = new Set();
  return input.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(key => !['rowId', 'serviceId', 'quantity'].includes(key))) fail(400, 'The request contains an unsupported field.');
    const service = billingService(config, item.serviceId);
    if (!service || !activeOn(service)) fail(400, 'Choose a service from the catalogue.');
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) fail(400, 'Enter a quantity from 1 to 100.');
    if (item.rowId !== undefined && (typeof item.rowId !== 'string' || !/^P\d{1,4}$/.test(item.rowId) || ids.has(item.rowId))) fail(400, 'The request contains an unsupported field.');
    if (item.rowId) ids.add(item.rowId);
    return item;
  });
}

// ---- Treatment volumes ----
// Provided, billed and remaining volume per planned period, across every patient's coded rows.
export function volumeReport(volumes = [], allRows, invoices = []) {
  const billed = new Set(invoices.filter(item => item.status === 'Issued' && ['Invoice', 'Co-payment'].includes(item.kind)).flatMap(item => item.lines.map(line => line.id)));
  return volumes.map(volume => {
    const rows = allRows.filter(row => row.status === 'Active' && row.kind === volume.kind && row.date.slice(0, 7) === volume.period);
    const used = rows.reduce((sum, row) => sum + row.quantity, 0), billedCount = rows.filter(row => billed.has(row.id)).reduce((sum, row) => sum + row.quantity, 0);
    return { ...volume, used, billed: billedCount, unbilled: used - billedCount, remaining: Math.max(0, volume.planned - used), state: used >= volume.planned ? 'Used up' : used >= volume.planned * 0.9 ? 'Nearly used' : 'Within plan' };
  });
}
// The volume a new service of this kind on this date would exceed, if any.
export function volumeExceeded(volumes = [], allRows, kind, date, adding = 1) {
  return volumeReport(volumes.filter(item => item.kind === kind && item.period === date.slice(0, 7) && item.limit !== 'Monitor only'), allRows).find(item => item.used + adding > item.planned) || null;
}

// ---- Demo debt information ----
// Fictional overdue amounts the mock billing system knows about, keyed by personal code.
export const seedDebts = { '99000002051': [{ reference: 'ARV-DEMO-2026-0417', amount: 35, dueDate: '2026-10-15', note: 'Bed-day fees, October stay' }] };
export function debtStatus(patient, invoices = [], now = getDemoNow()) {
  const today = tallinnDate(now);
  const overdue = (seedDebts[patient.personalCode] || []).filter(item => item.dueDate < today);
  const open = invoices.filter(item => item.patientId === patient.id && item.status === 'Issued' && item.payer?.type === 'Person' && item.total > 0).map(item => ({ reference: item.number, amount: item.total, dueDate: item.dueDate }));
  const owed = round([...overdue, ...open].reduce((sum, item) => sum + item.amount, 0));
  return { status: overdue.length ? 'Overdue debt' : open.length ? 'Open invoices' : 'No debt', overdue, open, total: owed };
}
