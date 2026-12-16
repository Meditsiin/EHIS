// Support work is projected from the same authoritative records as the chart.
// Never send a clinical workspace and then try to hide sections in the browser.
import { allows, fieldAccessLevel } from '../ehr/permissions.js';
import { canReadWardPatient } from '../ehr/wards.js';
import { canViewBilling, billingCoverage, canCheckDebt } from '../ehr/billing.js';
import { insuranceAt } from '../ehr/patient-case.js';
import { chargeReference } from './ehr-billing.mjs';

const pick = (source, keys) => Object.fromEntries(keys.filter(key => source?.[key] !== undefined).map(key => [key, source[key]]));
export const directoryAccess = user => !user.studyIds && user.supportRole === 'registrar' && allows(user, 'register');

export function supportAccess(user, record) {
  if (!record || record.patient.mergedInto || user.studyIds) return false;
  if (directoryAccess(user)) return true;
  if (!canReadWardPatient(user, record)) return false;
  if (user.supportRole === 'ward-assistant') return allows(user, 'bookTransport') || allows(user, 'book');
  return user.supportRole === 'billing' && canViewBilling(user);
}

// Check both the path and the resolved owner. In particular, invoices, appointments
// and transports can be addressed directly by ID with no patient in the body.
export function supportRoute(user, method, route) {
  if (method === 'GET') return ['/clock', '/workspace', '/ops/notice'].includes(route) || (route === '/patients' && directoryAccess(user));
  if (directoryAccess(user)) {
    if (method === 'POST' && (route === '/patients' || route === '/addresses/search')) return true;
    if (method === 'PUT' && /^\/patients\/[^/]+\/details\/contact$/.test(route)) return allows(user, 'editPatient');
  }
  if (method !== 'POST') return false;
  if (user.supportRole === 'billing') return canViewBilling(user) &&
    /^\/billing\/(?:services(?:\/[^/]+\/(?:void|recode))?|invoices(?:\/[^/]+\/(?:retry|correct|cancel))?|plans|advance|debt\/[^/]+)$/.test(route);
  if (user.supportRole === 'ward-assistant' && allows(user, 'bookTransport') && /^\/transports(?:\/[^/]+\/(?:status|move))?$/.test(route)) return true;
  return (directoryAccess(user) || user.supportRole === 'ward-assistant') && allows(user, 'book') &&
    /^\/appointments(?:\/[^/]+\/(move|cancel|no-show))?$/.test(route);
}

export function supportOwner(route, body, snapshot) {
  const [, area, id, key] = route.split('/');
  if (area === 'patients') return id;
  if (area === 'appointments' && id) return snapshot.outpatient.appointments.find(item => item.id === id)?.patientId;
  if (area === 'transports' && id) return snapshot.records.find(record => record.transports.some(item => item.id === id))?.patient.id;
  if (area === 'billing' && key) {
    if (id === 'debt') return key;
    if (id === 'invoices') return snapshot.billing.invoices.find(invoice => invoice.id === key)?.patientId;
    if (id === 'services') return snapshot.billing.stored.find(row => row.id === key)?.patientId || key.split('|')[0];
  }
  return body.patientId;
}

function calendarView(calendar, patientId) {
  return {
    templates: calendar.templates,
    blocks: calendar.blocks.map(item => pick(item, ['id','templateId','userId','room','deviceId','clinic','start','end','status'])),
    appointments: calendar.appointments.map(item => {
      const slot = pick(item, ['id','templateId','userId','staffIds','room','clinic','deviceId','start','end','status','version']);
      return item.patientId === patientId ? { ...slot, patientId, visitType: item.visitType } : { ...slot, anonymous: true };
    }),
  };
}

function accountLine(row) {
  const { diagnosisCode, ...line } = row;
  if (!line.id.includes('|med|')) return line;
  return { ...line, id: chargeReference(line.id), label: 'Medicine', ...(row.source && {
    source: 'medicine:*', tariffLabel: '', ruleKey: chargeReference(`${row.patientId}|${row.encounterId}|med|${row.serviceId || row.source}|${row.label}`),
  }) };
}

function accountView(record, snapshot, billing, user, result) {
  const id = record.patient.id;
  const config = pick(snapshot.admin.config, ['services','payers','rules','volumes','orgUnits']);
  result.admin = { config };
  const own = items => items.filter(item => item.patientId === id);
  const { invoices, messages, plans } = billing.payload(snapshot.billing, user);
  const history = own(snapshot.billing.messages).filter(item => item.type !== 'debt')
    .map(item => ({ ...pick(item, ['id','sentAt']), answer: pick(item.answer, ['status','reason']) }));
  result.billing = { invoices: own(invoices).map(invoice => ({
      ...invoice, lines: invoice.lines.map(accountLine), payer: pick(invoice.payer, ['id','type','label','discount','funding','documentReference']),
    })), stored: [], plans: own(plans),
    messages: [...history, ...(canCheckDebt(user) ? own(messages).filter(item => item.type === 'debt') : [])] };
  const encounters = record.encounters.map(item => pick(item, ['id','type','status','start','end','providerId']));
  const chargeRows = {}, funding = {};
  for (const encounter of encounters) {
    funding[encounter.id] = billingCoverage(record.patient, encounter, config);
    chargeRows[encounter.id] = billing.rowsOf(snapshot, record, encounter.id).map(row => accountLine(pick(row, [
      'id','patientId','encounterId','providerId','source','date','label','quantity','origin','status','kind','serviceId',
      'codes','price','amount','site','minutes','study','sponsorPayerId','studyId','studySponsor','bedFee','tariffReview',
      'tariffLabel','serviceOrderId','version','recodedServiceId','recordedBy','changedBy','reason',
    ])));
  }
  return { chargeRows, funding, encounters };
}

export function supportWorkspace(user, snapshot, selectedId, billing) {
  const eligible = snapshot.records.filter(record => supportAccess(user, record));
  const result = { records: [], orders: [], eventUpdates: [], staffUpdates: [], support: { directory: [] } };
  const registration = directoryAccess(user), assistant = user.supportRole === 'ward-assistant';
  if (!registration) result.support.directory = eligible.map(({ patient }) => ({
    ...pick(patient, ['id','name','dob']), ...(assistant && { bed: patient.location?.bed }),
    ...(user.supportRole === 'billing' && { rejected: snapshot.billing.invoices.some(invoice => invoice.patientId === patient.id && invoice.status === 'Rejected') }),
  }));
  const record = eligible.find(item => item.patient.id === selectedId);
  if (!record) return result;
  const patient = pick(record.patient, ['id','name','dob','age','sex','initials']);
  if (fieldAccessLevel(user, 'personalCode') !== 'none') patient.personalCode = record.patient.personalCode;
  const row = { patient, encounters: [] };
  if (registration) {
    patient.contact = pick(record.patient.contact, ['phone','email','address'].filter(key => fieldAccessLevel(user, 'contact.' + key) !== 'none'));
    if (patient.personalCode) patient.insurance = insuranceAt(record.patient);
  }
  if ((assistant || registration) && allows(user, 'book')) {
    result.support.booking = true;
    result.outpatient = calendarView(snapshot.outpatient, patient.id);
  }
  if (assistant && allows(user, 'bookTransport')) {
    patient.location = pick(record.patient.location, ['setting','ward','bed']);
    row.transports = record.transports;
    row.events = record.events.filter(event => event.type === 'imaging' && event.status === 'Ordered')
      .map(event => pick(event, ['id','label','plannedAt','status']));
  }
  if (user.supportRole === 'billing') Object.assign(row, accountView(record, snapshot, billing, user, result));
  result.records.push(row);
  return result;
}
