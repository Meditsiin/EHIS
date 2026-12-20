// Support work is projected from the same authoritative records as the chart.
// Never send a clinical workspace and then try to hide sections in the browser.
import { allows, fieldAccessLevel } from '../ehr/permissions.js';
import { canReadWardPatient } from '../ehr/wards.js';
import { canViewBilling, billingCoverage, canCheckDebt } from '../ehr/billing.js';
import { insuranceAt } from '../ehr/patient-case.js';
import { getDemoNow } from '../ehr/model.js';
import { chargeReference } from './ehr-billing.mjs';
import { openReferrals } from '../ehr/referrals.js';

const pick = (source, keys) => Object.fromEntries(keys.filter(key => source?.[key] !== undefined).map(key => [key, source[key]]));
export const directoryAccess = user => !user.studyIds && user.supportRole === 'registrar' && allows(user, 'register');

// SIM17: billing reaches a stay or visit of the last 30 days (still open or ended), or a rejected invoice, on any ward.
// The support workspace still projects only account data, never clinical notes.
function billingReach(record, billing) {
  const since = Date.parse(getDemoNow()) - 30 * 24 * 3600000;
  return record.encounters.some(item => !['Cancelled', 'Scheduled'].includes(item.status) && (item.status === 'Active' || Date.parse(item.end || item.start) >= since))
    || Boolean(billing?.invoices?.some(invoice => invoice.patientId === record.patient.id && invoice.status === 'Rejected'));
}
// SIM17: a ward assistant also moves patients of other units (ED, ICU, X-ray) while their transport is open; transport details only.
const nextTransport = record => (record.transports || []).filter(item => ['Booked', 'Accepted', 'Departed'].includes(item.status))
  .toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time))[0];
const openTransport = (user, record) => user.supportRole === 'ward-assistant' && allows(user, 'bookTransport') && !!nextTransport(record);
export function supportAccess(user, record, snapshot) {
  if (!record || record.patient.mergedInto || user.studyIds) return false;
  if (directoryAccess(user)) return true;
  if (user.supportRole === 'billing' && canViewBilling(user) && billingReach(record, snapshot?.billing)) return true;
  if (!canReadWardPatient(user, record)) return openTransport(user, record);
  if (user.supportRole === 'ward-assistant') return allows(user, 'bookTransport') || allows(user, 'book') || allows(user, 'recordContacts');
  return user.supportRole === 'billing' && canViewBilling(user);
}

// Check both the path and the resolved owner. In particular, invoices, appointments
// and transports can be addressed directly by ID with no patient in the body.
export function supportRoute(user, method, route) {
  if (method === 'GET') return ['/clock', '/workspace', '/ops/notice'].includes(route) || (route === '/patients' && directoryAccess(user));
  if ((directoryAccess(user) || user.supportRole === 'ward-assistant') && allows(user, 'recordContacts')) {
    if (method === 'PUT' && /^\/patients\/[^/]+\/details\/contacts?$/.test(route)) return true;
    if (method === 'POST' && route === '/addresses/search') return true;
  }
  if (directoryAccess(user)) {
    if (method === 'POST' && (route === '/patients' || route === '/addresses/search' || /^\/patients\/[^/]+\/identify$/.test(route))) return true;
    // SIM17: registration records the language (interpreter) and other insurance such as an EHIC.
    if (method === 'PUT' && /^\/patients\/[^/]+\/details\/(?:language|otherInsurance)$/.test(route)) return allows(user, 'editPatient');
  }
  if (method !== 'POST') return false;
  // SIM17: the service and recode pickers search the tariff catalogue (reference data only).
  if (user.supportRole === 'billing' && route === '/catalogues/search') return canViewBilling(user);
  if (user.supportRole === 'billing') return canViewBilling(user) &&
    /^\/billing\/(?:services(?:\/[^/]+\/(?:void|recode))?|invoices(?:\/[^/]+\/(?:retry|correct|cancel))?|plans|advance|debt\/[^/]+)$/.test(route);
  if (user.supportRole === 'ward-assistant' && allows(user, 'bookTransport') && /^\/transports(?:\/[^/]+\/(?:status|move))?$/.test(route)) return true;
  return (directoryAccess(user) || user.supportRole === 'ward-assistant') && allows(user, 'book') &&
    /^\/appointments(?:\/[^/]+\/(move|cancel|no-show))?$/.test(route);
}

// SIM16: a care assistant (hooldaja) records observations, basic care (ehr/nursing.js careAssistantInterventions), fluids
// and missed observations, charts intake on a nutrition plan and corrects their own bedside checks (ehr/specialties.js canAddEntry), messages the nurse (e.g. a skin finding),
// reports a safety incident and keeps their own notification settings. Every other change
// (medicines, notes, care plan, orders, scores, billing) is refused here, whatever rights the account was given.
export const careAssistantRoute = (method, route) => method === 'POST'
  ? route === '/vitals' || route === '/incidents' || /^\/nursing\/patients\/[^/]+\/(?:interventions|fluids|observations-not-done)$|^\/specialties\/[\w-]+\/entry(?:-correct)?$/.test(route) || /^\/teamwork\/messages(?:\/[^/]+\/read)?$|^\/teamwork\/notices\/[^/]+\/read$/.test(route)
  : method === 'PUT' && route === '/case-notifications';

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
  return { ...line, id: chargeReference(line.id), label: 'Medicine administered in hospital', ...(row.source && {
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

export function supportWorkspace(user, snapshot, selectedId, billing, bedPlans = []) {
  const eligible = snapshot.records.filter(record => supportAccess(user, record, snapshot));
  const result = { records: [], orders: [], eventUpdates: [], staffUpdates: [], support: { directory: [] } };
  const registration = directoryAccess(user), assistant = user.supportRole === 'ward-assistant';
  if (!registration) result.support.directory = eligible.map(record => {
    // The assistant's home list says which patients have a transport job (time and route only).
    const { patient } = record, transport = assistant && allows(user, 'bookTransport') && nextTransport(record);
    return {
      ...pick(patient, ['id','name','dob']), ...(assistant && { bed: patient.location?.bed }),
      ...(transport && { transport: pick(transport, ['time','from','to','status']) }),
      ...(user.supportRole === 'billing' && { rejected: snapshot.billing.invoices.some(invoice => invoice.patientId === patient.id && invoice.status === 'Rejected') }),
    };
  });
  const record = eligible.find(item => item.patient.id === selectedId);
  if (!record) return result;
  const patient = pick(record.patient, ['id','name','dob','age','sex','initials', ...(registration ? ['unknown'] : [])]);
  if (fieldAccessLevel(user, 'personalCode') !== 'none') patient.personalCode = record.patient.personalCode;
  const row = { patient, encounters: [] };
  const onWard = registration || canReadWardPatient(user, record);
  if (registration || (assistant && onWard && allows(user, 'recordContacts'))) {
    patient.contact = pick(record.patient.contact, ['phone','email','address','nextOfKin'].filter(key => fieldAccessLevel(user, 'contact.' + key) !== 'none'));
    if (assistant && fieldAccessLevel(user, 'contacts') !== 'none') patient.contacts = record.patient.contacts || [];
  }
  if (registration) {
    if (patient.personalCode) patient.insurance = insuranceAt(record.patient);
    Object.assign(patient, pick(record.patient, ['language', 'otherInsurance']));
  }
  if ((assistant || registration) && onWard && allows(user, 'book')) {
    result.support.booking = true;
    result.outpatient = calendarView(snapshot.outpatient, patient.id);
    // Registration needs the open booking reference, never the clinical question or history.
    if (registration) result.referrals = openReferrals(snapshot.referrals, { patientId: patient.id })
      .map(item => pick(item, ['id', 'patientId', 'targetType', 'targetId', 'priority', 'requester', 'status', 'createdAt']));
  }
  if (assistant && allows(user, 'bookTransport')) {
    patient.location = pick(record.patient.location, ['setting','ward','bed']);
    row.transports = record.transports;
    row.events = onWard ? record.events.filter(event => event.type === 'imaging' && event.status === 'Ordered')
      .map(event => pick(event, ['id','label','plannedAt','status'])) : [];
    // The planned discharge's receiving institution prefills the transport destination (SIM16 decision 1).
    const stay = record.encounters.find(item => item.type === 'Inpatient' && item.status === 'Active');
    const plan = stay && bedPlans.find(item => item.patientId === record.patient.id && item.encounterId === stay.id);
    if (plan?.receiving) {
      row.encounters = [pick(stay, ['id','type','status'])];
      result.bedPlans = [pick(plan, ['patientId','encounterId','receiving'])];
    }
  }
  if (user.supportRole === 'billing') Object.assign(row, accountView(record, snapshot, billing, user, result));
  result.records.push(row);
  return result;
}
