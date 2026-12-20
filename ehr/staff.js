import { panels, tests as testCatalog, testLabels, labRouteFor } from './model.js';
import { t, recordText } from './i18n.js';
import { pageHeading } from './views.js';
import { emptyAllergyLabel, realAllergies } from './patient-case.js';
import { activeIsolation } from './infection-oncology.js';

// A return awaiting stock release is still laboratory work, even after the ward completes the order.
export const bloodBankWork = order => ['Ordered', 'Ready', 'In progress'].includes(order.status)
  || order.unitsIssued?.some(unit => ['Crossmatched', 'Returned'].includes(unit.status));

// Fictional contracts for the demo. These are not assertions about real providers.
export const partnerLabs = [
  { id: 'north', name: 'Põhjala Diagnostika' },
  { id: 'south', name: 'Lõuna Referentlabor' },
];
export const partnerLab = id => partnerLabs.find(lab => lab.id === id);
export function labDestination({ labRoute, performingLabId }) {
  if (labRoute !== 'external') return '';
  const lab = partnerLab(performingLabId);
  return lab ? t('External') + ' · ' + lab.name : t('External');
}
export function labRouteFilter(id, selected = '') {
  return `<select id="${id}" data-native-select aria-label="${t('Performing laboratory')}">${[
    ['', t('All laboratories')], ['in-house', t('In-house')], ['external', t('External')],
  ].map(([value, name]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${name}</option>`).join('')}</select>`;
}

export const staffStatuses = {
  laboratory: ['Awaiting collection', 'Collected', 'Specimen received', 'In progress', 'Released', 'Cancelled'],
  radiology: ['Scheduled', 'In progress', 'Performed', 'Released', 'Cancelled'],
};

export function withWorkflowHistory(previous, update) {
  const entry = item => ({ status: item.status, at: item.at, by: item.by, ...(item.performingLabId ? { performingLabId: item.performingLabId } : {}), ...(item.reason ? { reason: item.reason } : {}), ...(item.lateReason ? { lateReason: item.lateReason } : {}) });
  const history = previous?.history || (previous?.at ? [entry(previous)] : []);
  return { ...update, history: [...history, ...(update.at ? [entry(update)] : [])] };
}

function resultValues(record, observationIds = []) {
  const wanted = new Set(observationIds);
  return record.observations.filter(item => wanted.has(item.id)).map(item => ({
    label: testCatalog[item.testId].shortLabel,
    value: item.value,
    ...(item.decimals ? { decimals: item.decimals } : {}),
    unit: testCatalog[item.testId].unit,
    observationId: item.id,
    time: item.time,
  }));
}

function eventStatus(event, role) {
  if (event.status === 'Cancelled') return 'Cancelled';
  if (event.status === 'Done') return 'Released';
  if (event.status === 'Result pending') return role === 'laboratory' ? 'In progress' : 'Performed';
  return role === 'laboratory' ? 'Awaiting collection' : 'Scheduled';
}

export function getStaffItems({ role, records, orders = [], staffUpdates = [] }) {
  if (!staffStatuses[role]) return [];
  const items = [];
  for (const record of records) {
    const identity = { role, patientId: record.patient.id, patientName: record.patient.name, ...(role === 'laboratory' ? { labRoute: 'in-house' } : {}) };
    const relevantEvents = record.events.filter(event => event.type === (role === 'laboratory' ? 'laboratory' : 'imaging') && !(role === 'radiology' && event.destinationId));
    for (const event of relevantEvents) {
      const report = role === 'radiology' ? record.imaging.find(report => report.id === event.reportId) : undefined;
      const panel = panels.find(panel => panel.id === event.panelId);
      items.push({
        ...identity,
        id: `event:${record.patient.id}:${event.id}`,
        encounterId: event.encounterId || 'current',
        label: event.label,
        type: event.type,
        status: report?.status === 'Final' ? 'Released' : eventStatus(event, role),
        time: event.plannedAt || event.time,
        untimed: event.untimed === true,
        tests: [...(event.tests || (panel ? testLabels(panel.testIds) : []))],
        specimen: event.specimen || panel?.specimen || '',
        results: resultValues(record, event.observationIds),
        sourceEventId: event.id,
        ...(report ? { report } : {}),
        indication: event.indication || report?.indication || event.detail,
        // W9 imaging orders: priority highlighting and the order behind the work item.
        ...(event.imagingOrderId ? { imagingOrderId: event.imagingOrderId, priority: event.priority, external: event.external } : {}),
        ...(event.portable ? { portable: true } : {}),
      });
    }
    if (role === 'radiology') {
      const linkedReports = new Set(relevantEvents.map(event => event.reportId).filter(Boolean));
      for (const report of record.imaging.filter(report => !linkedReports.has(report.id))) {
        items.push({
          ...identity,
          id: `report:${record.patient.id}:${report.id}`,
          encounterId: report.encounterId,
          label: report.title,
          type: 'imaging',
          status: report.status === 'Final' ? 'Released' : 'Performed',
          time: report.time,
          tests: [], specimen: '', results: [], report,
          indication: report.indication,
        });
      }
    }
    if (role === 'laboratory') {
      for (const order of orders.filter(order => order.patientId === record.patient.id)) {
        items.push({
          ...identity,
          id: `order:${record.patient.id}:${order.id}`,
          encounterId: order.encounterId === undefined ? 'current' : order.encounterId,
          label: order.label, indication: order.indication,
          labRoute: order.labRoute || labRouteFor(order.testIds?.[0] || ''),
          type: 'laboratory',
          status: order.status === 'cancelled' ? 'Cancelled' : 'Awaiting collection',
          time: order.scheduledAt,
          tests: [...order.tests], ...(order.surgicalSpecimen ? { specimenType: order.specimen } : {}), specimen: order.surgicalSpecimen ? `${order.specimen} · ${order.surgicalSpecimen.container} · ${order.surgicalSpecimen.site} · ${order.surgicalSpecimen.side} · ${order.surgicalSpecimen.material}` : order.specimen, surgicalSpecimen: order.surgicalSpecimen, results: [], orderId: order.id, ...(order.pointOfCare || order.testIds?.some(id => testCatalog[id]?.poc) ? { pointOfCare: true } : {}),
          // r5: urgent lab orders are highlighted and sorted first like urgent imaging; the placer is shown in the work item.
          // A routine order with cito tests is handled as urgent; urgentTests names them (SIM13 4L2: on the worklist only when some tests are routine).
          priority: order.priority === 'urgent' || order.urgentTestIds?.length ? 'Urgent' : 'Routine', urgentTests: (order.urgentTestIds || []).map(id => testCatalog[id].shortLabel), requester: order.requester || null, orderedAt: order.createdAt, ...(order.cancelReason ? { reason: order.cancelReason } : {}), ...(order.repeatOf ? { repeatOf: order.repeatOf, repeatReason: order.repeatReason } : {}),
          ...(order.repeatedBy ? { repeatedBy: order.repeatedBy } : {}),
        });
      }
    }
  }
  return items.map(item => {
    const update = staffUpdates.find(update => update.id === item.id && update.patientId === item.patientId && update.role === role);
    return update && item.status !== 'Cancelled' && (staffStatuses[role].includes(update.status) || (role === 'laboratory' && update.status === 'Partially released'))
      ? { ...item, ...(update.performingLabId ? { performingLabId: update.performingLabId } : {}), status: update.status, statusBy: update.by, statusAt: update.at, ...(update.reason ? { reason: update.reason } : {}), ...(update.collectedBy ? { collectedBy: update.collectedBy } : {}), ...(update.collectedAt ? { collectedAt: update.collectedAt } : {}), ...(update.lateReason ? { lateReason: update.lateReason } : {}), ...(update.collectionSite ? { collectionSite: update.collectionSite } : {}), ...(update.receivedAt ? { receivedAt: update.receivedAt } : {}) }
      : item;
  }).sort((a, b) => {
    const closed = item => ['Released', 'Cancelled'].includes(item.status);
    const urgency = item => closed(item) ? 0 : ({ Urgent: 1, Emergency: 2 })[item.priority] || 0;
    return Number(closed(a)) - Number(closed(b)) || urgency(b) - urgency(a) || new Date(b.time) - new Date(a.time);
  });
}

// A chart only needs one patient's orders, including earlier visits in a repeating series.
export function patientLabWorkflow(record, { orders, staffUpdates }) {
  const selected = orders.filter(order => order.patientId === record.patient.id);
  const items = getStaffItems({ role: 'laboratory', records: [record], orders: selected, staffUpdates });
  const byOrder = new Map(items.filter(item => item.orderId).map(item => [item.orderId, item]));
  const pending = selected.filter(order => order.seriesId && order.status === 'ordered' && byOrder.get(order.id)?.status === 'Awaiting collection')
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  return { selected, byOrder, remaining: Map.groupBy(pending, order => order.seriesId) };
}

// The order stays 'ordered' through collection and receipt. Its workflow supplies the current stage.
export function workflowEvent(event, item) {
  if (!item || event.patientId !== item.patientId) return event;
  const status = item.status === 'Released' ? 'Done' : item.status === 'Cancelled' ? 'Cancelled'
    : ['Awaiting collection', 'Scheduled'].includes(item.status) ? 'Ordered' : 'Result pending';
  const showStage = event.type === 'laboratory' && (event.orderId || event.status === 'Ordered');
  return { ...event, status, workflowStatus: item.status,
    ...(showStage ? { detail: item.status } : {}), ...(item.collectedAt ? { time: item.collectedAt } : {}) };
}

// Translate the catalogue terms independently of free text and the container identifier.
export function specimenText(item) {
  const part = item.surgicalSpecimen;
  if (!part || !item.specimenType) return recordText(item.specimen);
  return [recordText(item.specimenType), part.container, part.site, recordText(part.side), part.material].join(' · ');
}

export function specimenLinks(item, h) {
  if (!item.repeatOf && !item.repeatedBy) return '';
  const links = [item.orderId];
  if (item.repeatOf) links.push(t('Replaces {id}', { id: item.repeatOf }));
  if (item.repeatedBy) links.push(t('Replacement {id}', { id: item.repeatedBy }));
  if (item.repeatOf && item.status === 'Awaiting collection') links.push(t('Ward nurse'), t('Collect the replacement specimen'));
  return `<p class="small"><strong>${h(links.join(' · '))}</strong></p>`;
}

export function renderStaffWorkspace({ role, records, orders = [], staffUpdates = [], labResults = [], infections = [], notices = [], h, icon, stamp, actions = '', labRoute = '', labView = null }) {
  const items = getStaffItems({ role, records, orders, staffUpdates })
    // SIM17 B3a: a bedside test is recorded on the ward, so it is not laboratory work.
    .filter(item => role !== 'laboratory' || (!item.pointOfCare && (!labRoute || item.labRoute === labRoute)));
  // Wave 8: a released preliminary culture (Gram stain only) must not read as a finished result in the list.
  const preliminary = item => item.status === 'Released' && labResults.some(row => row.orderId === item.orderId && row.patientId === item.patientId && row.micro?.preliminary);
  const pendingAnalyses = item => {
    if (item.status !== 'Partially released') return '';
    const pending = labResults.find(row => row.id === item.id && row.patientId === item.patientId)?.pending;
    return pending?.length ? `<p class="small">${h(t('Pending analyses'))} · ${pending.map(id => h(recordText(testCatalog[id]?.shortLabel || id))).join(', ')}</p>` : '';
  };
  const laboratory = role === 'laboratory';
  // SIM13 3X5: recorded allergies (contrast, premedication) are visible on the imaging worklist row.
  const allergies = item => {
    const patient = records.find(record => record.patient.id === item.patientId)?.patient;
    if (!patient) return '';
    const list = realAllergies(patient);
    return list.length ? `<p class="small"><span class="badge news-high">${t('Allergies')}</span> ${h(list.join(', '))}</p>`
      : `<p class="small">${h(t(emptyAllergyLabel(patient)))}</p>`;
  };
  // SIM16: where the radiographer finds the patient: ward and bed, isolation, and a portable (bedside) examination.
  const place = item => { const location = records.find(record => record.patient.id === item.patientId)?.patient.location, isolation = activeIsolation(item.patientId, infections);
    return `<p class="small">${item.portable ? `<span class="badge amber">${t('Portable (bedside)')}</span> ` : ''}${isolation.map(row => `<span class="badge news-high">${h(t('{type} isolation', { type: t(row.isolation) }))}</span> `).join('')}${location?.ward ? h([recordText(location.ward), location.bed ? t('Bed {number}', { number: location.bed }) : ''].filter(Boolean).join(' · ')) : ''}</p>`; };
  // SIM12 1L6: a culture being processed is incubating.
  const incubating = item => laboratory && item.status === 'In progress' && item.tests.some(label => Object.values(testCatalog).some(test => test.micro && /culture/i.test(test.label) && [test.label, test.shortLabel].includes(label)));
  const title = laboratory ? 'Lab tests' : 'Imaging worklist';
  const pending = items.filter(item => !['Released', 'Cancelled'].includes(item.status)).length;
  const released = items.filter(item => item.status === 'Released').length;
  // SIM16 4a1: a performed examination waits for the radiologist's report, so the counts show what each role has left.
  const count = statuses => items.filter(item => statuses.includes(item.status)).length;
  const metrics = laboratory ? [['Work items', items.length], ['Open workflow', pending], ['Released', released]] : [['To perform', count(['Scheduled', 'In progress'])], ['Awaiting report', count(['Performed'])], ['Released', released]];
  // SIM16 4a2: cancelled examinations stay available but folded away below the open work.
  const shown = laboratory ? items : items.filter(item => item.status !== 'Cancelled'), cancelled = laboratory ? [] : items.filter(item => item.status === 'Cancelled');
  const table = list => `<div class="table-scroll"><table><thead><tr><th>${t('Patient')}</th><th>${t(laboratory ? 'Test / panel' : 'Examination')}</th><th>${t(laboratory ? 'Collection / sample' : 'Examination time')}</th><th>${t('Workflow status')}</th><th>${t('Action')}</th></tr></thead><tbody>${list.map(item => `<tr><td>${laboratory ? h(item.patientName) : `<button class="source-link" data-patient="${h(item.patientId)}" aria-label="${h(t('Open {patient} chart', { patient: item.patientName }))}">${h(item.patientName)}</button>`}<p class="muted small">${h([records.find(record => record.patient.id === item.patientId)?.patient.personalCode, item.patientId].filter(Boolean).join(' · '))}</p></td><td>${h(recordText(item.label))}${specimenLinks(item, h)}${item.priority && item.priority !== 'Routine' ? ` <span class="badge ${item.priority === 'Emergency' ? 'news-high' : 'amber'}">${t(item.priority)}${item.urgentTests?.length && item.urgentTests.length < item.tests.length ? ': ' + h(item.urgentTests.map(test => recordText(test)).join(', ')) : ''}</span>` : ''}${item.labRoute === 'external' ? ` <span class="badge amber">${h(labDestination(item))}</span>` : item.external ? ` <span class="badge neutral">${t('External')}</span>` : ''}${item.specimen ? `<p class="muted small">${h(specimenText(item))}</p>` : ''}${laboratory && item.indication ? `<p class="muted small">${h(recordText(item.indication))}</p>` : ''}${laboratory ? '' : place(item) + allergies(item)}</td><td>${item.untimed ? h(t('Without a time')) : laboratory && item.collectedAt ? `${t('Collected')} ${stamp(item.collectedAt)}${item.time !== item.collectedAt ? `<p class="muted small">${t('Planned')} ${stamp(item.time)}</p>` : ''}` : stamp(item.time)}</td><td><span class="badge ${item.status === 'Released' ? 'teal' : item.status === 'Cancelled' ? 'neutral' : 'amber'}">${t(incubating(item) ? 'Incubating' : item.status)}${!laboratory && item.status === 'Performed' ? ' · ' + t('Awaiting report') : ''}</span>${pendingAnalyses(item)}${preliminary(item) ? ` <span class="badge amber">${t('Preliminary')}</span>` : ''}</td><td><button class="text-button" data-staff-item="${h(item.id)}" data-staff-patient="${h(item.patientId)}" aria-label="${h(t('Open {label} for {name}', { label: recordText(item.label), name: item.patientName }))}">${icon(laboratory ? 'lab' : 'imaging')} ${t('Open work item')}</button></td></tr>`).join('')}</tbody></table></div>`;
  // SIM16 (owner decision 8): urgent and emergency examinations performed, announced to the reporting radiologist until read or reported (SIM17 RAD-NOTICE).
  const performedNotices = laboratory ? '' : notices.filter(row => !row.readAt && row.label === 'Urgent study performed').map(row => [row, items.find(item => item.id === row.sourceId)]).filter(([, item]) => item?.status === 'Performed')
    .map(([row, item]) => `<div class="feedback critical-banner" role="status"><span><strong>${t('Urgent study performed')}</strong> · ${h(item.patientName)} · ${h(recordText(item.label))} · ${stamp(item.statusAt || row.at)}</span><span class="inline-actions"><button class="secondary-button" data-staff-item="${h(item.id)}" data-staff-patient="${h(item.patientId)}">${icon('imaging')} ${t('Open work item')}</button><button class="secondary-button" data-tw-notice="${h(row.id)}">${t('Mark read')}</button></span></div>`).join('');
  // SIM17: one urgent item per massive transfusion pack for the blood bank, until every order of the pack is crossmatched or started.
  const packs = laboratory ? Object.values(Object.groupBy(records.flatMap(record => (record.bloodOrders || []).filter(order => order.mtpId && order.status === 'Ordered' && record.bloodProtocols?.some(protocol => protocol.id === order.mtpId && protocol.status === 'Active'))), order => `${order.mtpId}|${order.mtpPack}`)) : [];
  const packNotices = labView?.selected === 'blood' ? '' : packs.map(([order]) => `<div class="feedback warning critical-banner" role="status"><span><strong>${t('Massive transfusion pack {pack}: prepare units', { pack: order.mtpPack })}</strong> · ${h(order.patient.name)} · ${stamp(order.orderedAt)}</span><span class="inline-actions"><button class="secondary-button" data-io-lab-tab="blood">${icon('lab')} ${t('Blood bank')}</button></span></div>`).join('');
  const heading = pageHeading(h(t(title)), '', `${actions}<button class="secondary-button" data-action="refresh-worklist">${t('Refresh')}</button>`);
  const navigation = labView?.tabs || '';
  if (labView?.body) return `${heading}<div class="workspace-main">${navigation}${packNotices}${labView.body}</div>`;
  return `${heading}
    <div class="workspace-main">
      ${navigation}${performedNotices}${packNotices}<div class="metrics">${metrics.map(([label, count]) => `<article class="metric-card"><div class="metric-label">${t(label)}</div><div class="metric-value">${count}</div></article>`).join('')}</div>
      <section class="panel"><div class="panel-header"><div><h2>${t('Work items')}</h2><p>${t('Open tasks first · released records retained below')}</p></div><div class="row wrap">${laboratory ? labRouteFilter('staff-lab-route', labRoute) : ''}</div></div>
      ${shown.length ? table(shown) : `<p class="empty">${t('No work items are available for this staff workspace.')}</p>`}${cancelled.length ? `<details><summary>${t('Cancelled ({count})', { count: cancelled.length })}</summary>${table(cancelled)}</details>` : ''}</section>
      <p class="disclaimer">${t(laboratory ? 'Awaiting collection means no specimen has been received. Processing status and released results are tracked separately; changing workflow status does not create result values.' : 'Scheduled examinations and pending reports remain visible until released. This prototype contains report text and does not provide diagnostic image viewing.')}</p>
    </div>`;
}
