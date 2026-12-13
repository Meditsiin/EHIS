// Chart > Data exchange. No outside row is written into the local clinical workspace.
import { accessReasons } from './access-log.js';
import { t, localeTag } from './i18n.js';
import { vitalSigns } from './model.js';
import { allows } from './permissions.js';
import { h, richText } from './views.js';

const types = {
  patients: 'Patient', patient_details: 'Patient details', encounters: 'Encounter', ed_visits: 'Emergency visit',
  notes: 'Clinical note', diagnoses: 'Diagnosis', discharge_documents: 'Discharge summary', work_certificates: 'Certificate',
  care_transitions: 'Care transitions', referrals: 'Referral', consilia: 'Consultation', orders: 'Laboratory order',
  service_orders: 'Service order', lab_results: 'Laboratory results', imaging_orders: 'Imaging order', imaging_reports: 'Imaging report',
  medications: 'Medication', doses: 'Dose', home_medications: 'Home medications', infusion_events: 'Infusion',
  medication_entries: 'Medication chart', vitals: 'Vital signs', event_updates: 'Event', nursing_entries: 'Nursing care',
  icu_entries: 'Intensive care', operations: 'Operation', io_records: 'Fluid balance', specialty_records: 'Specialty care',
  case_scores: 'Scores', body_marks: 'Body diagram', form_values: 'Form', patient_forms: 'Patient forms', attachments: 'Attachment',
};
const stamp = value => value && Number.isFinite(new Date(value).getTime())
  ? new Date(value).toLocaleString(localeTag(), { timeZone: 'Europe/Tallinn', dateStyle: 'medium', timeStyle: 'short' }) : '';
const outsidePath = id => `patients/${encodeURIComponent(id)}/outside-records`;
const copiesReceived = new WeakSet();
const holdNotice = () => t('This hospital is in local-only mode. Outside records cannot be requested or updated. Verify any local copies independently before use.');

// Reads are local. Only charts with known copies need a status check outside Data exchange.
export function outsideNotice(record, api, root) {
  if (!record.hasOutsideSources && !copiesReceived.has(record)) return '';
  const patient = record.patient.id;
  queueMicrotask(async () => {
    const notice = root.querySelector('[data-outside-notice]');
    if (!notice || notice.dataset.outsideNotice !== patient) return;
    let message;
    try {
      const { sources, exchangeHeld } = await api(outsidePath(patient) + '?overview=1');
      const isolated = sources.filter(peer => peer.quarantined);
      const stale = sources.filter(peer => peer.lastError || peer.until <= Date.now());
      if (exchangeHeld) message = holdNotice();
      else if (isolated.length) message = t('Exchange suspended with {sites}. Review earlier records before relying on them.', { sites: isolated.map(peer => peer.name).join(', ') });
      else if (stale.length) message = t('Updates unavailable. The local copy may be out of date.');
    } catch { message = t('Outside records unavailable. Continue in the local chart and verify the source separately.'); }
    if (!message || !notice.isConnected) return;
    notice.hidden = false;
    notice.innerHTML = `${h(message)} <button class="text-button" data-care="exchange">${h(t('Data exchange'))}</button>`;
  });
  return `<div class="ix-outside-warning" role="status" data-outside-notice="${h(patient)}" hidden></div>`;
}

function rowHtml({ table, key, data }) {
  const date = stamp(data.time || data.at || data.recordedAt || data.createdAt || data.start);
  const details = [data.title, data.code, data.label, data.status && t(data.status)].filter(Boolean);
  if (table === 'vitals') {
    for (const { id, label, unit } of vitalSigns) {
      const value = data.values?.[id];
      if (Number.isFinite(value)) details.push(`${t(label)} ${value.toLocaleString(localeTag())} ${unit}`);
    }
  }
  return `<li><strong>${h(t(types[table] || 'Record'))}</strong> · ${h(date || t('Date unavailable'))}
    <div class="small muted">${h(t('Source reference'))} · ${h(key.join(' / '))}</div>
    ${details.length ? `<div>${h(details.join(' · '))}</div>` : ''}
    ${table === 'notes' && data.body ? richText(data.body) : ''}</li>`;
}

function hospitalBlock(hospital, rows, result, now) {
  const held = hospital.requestedAt;
  const isolated = hospital.quarantined || result === 'quarantined';
  const warning = isolated ? 'Exchange suspended. Review previous information and any decisions based on it.'
    : result === 'unreachable' || hospital.lastError ? 'Updates unavailable. The local copy may be out of date.'
    : result === 'none' || held && hospital.until <= now ? 'No current updates. Verify earlier information before use.' : '';
  const times = [
    held && t('Received {time}', { time: stamp(held) }),
    hospital.lastPullAt && t('Last hospital update check {time}', { time: stamp(hospital.lastPullAt) }),
    hospital.quarantinedAt && t('Isolated {time}', { time: stamp(hospital.quarantinedAt) }),
  ].filter(Boolean);
  return `<div class="ix-hospital" data-hospital="${h(hospital.id)}">
    <div class="row wrap"><strong>${h(hospital.name)}</strong><span class="badge ${isolated ? 'news-high' : warning ? 'amber' : 'neutral'}">${h(t(isolated ? 'Isolated' : held ? 'Local copy' : 'Listed source'))}</span></div>
    ${times.length ? `<p class="small muted">${h(times.join(' · '))}</p>` : ''}
    ${warning ? `<p class="ix-outside-warning" role="status">${h(t(warning))}</p>` : ''}
    ${rows.length ? `<details><summary>${h(t('Review {count} records from {hospital}', { count: rows.length, hospital: hospital.name }))}</summary>
      <p class="small muted">${h(t('This list includes selected details and source references. Consult the originating hospital for the complete record.'))}</p>
      <ul class="ix-list">${rows.map(rowHtml).join('')}</ul></details>` : ''}
  </div>`;
}

export function outsideView({ holders, sources, rows, results = [], exchangeHeld }, now = Date.now()) {
  const hospitals = new Map([...holders, ...sources].map(peer => [peer.id, peer]));
  const groups = new Map();
  for (const row of rows || []) {
    if (!groups.has(row.origin)) groups.set(row.origin, []);
    groups.get(row.origin).push(row);
  }
  const cards = [...hospitals.values()].map(peer => hospitalBlock(peer, groups.get(peer.id) || [], results.find(item => item.id === peer.id)?.status, now)).join('');
  const reasonOptions = Object.entries(accessReasons).filter(([id]) => id !== 'other').map(([id, label]) => `<option value="${id}">${h(t(label))}</option>`).join('');
  return `${exchangeHeld ? `<p class="ix-outside-warning" role="status">${h(holdNotice())}</p>` : ''}
    ${cards || `<p class="small muted">${h(t('No outside source is listed for this patient. This does not rule out records elsewhere.'))}</p>`}
    ${sources.length && !rows ? `<button class="secondary-button" data-outside-action="review">${h(t('Review local copies'))}</button>` : ''}
    ${sources.length && rows && !rows.length ? `<p class="small">${h(t('No records available for review.'))}</p>` : ''}
    ${!exchangeHeld && holders.some(peer => !peer.quarantined) ? `<form class="stack" data-outside-request>
      <p class="small">${h(t('Request records from all listed hospitals except isolated sites. This sends the fictional patient code, your staff details and reason to each site.'))}</p>
      <div class="row wrap"><label class="field">${h(t('Reason for access'))}<select name="reason" required><option value="">${h(t('Choose a reason for access.'))}</option>${reasonOptions}</select></label>
      <button class="primary-button" type="submit">${h(t('Request outside records'))}</button></div></form>` : ''}`;
}

export function outsidePanel(app) {
  const record = app.record();
  if (record.restricted || !allows(app.state.currentUser, 'exchangeData')) return '';
  const patient = record.patient.id;
  // Only the local directory is loaded automatically. Never block local chart rendering on a partner.
  queueMicrotask(() => {
    const panel = app.root.querySelector('[data-outside-patient]');
    if (!panel || panel.dataset.outsidePatient !== patient || panel.dataset.ready) return;
    panel.dataset.ready = 'true';
    const body = panel.querySelector('.panel-body'), message = panel.querySelector('[role="status"]');
    let busy = false;
    async function load(action, request) {
      if (busy) return;
      busy = true;
      message.textContent = t(request ? 'Waiting for other hospitals. You can continue local work.' : 'Loading…');
      panel.querySelectorAll('button,select').forEach(control => { control.disabled = true; });
      try {
        const view = await app.api(outsidePath(patient) + '?' + action + '=1', request);
        if (view.sources.length) copiesReceived.add(record);
        if (!panel.isConnected) return;
        body.innerHTML = outsideView(view);
        message.textContent = request ? t('Hospitals that returned records: {count}', { count: view.results.filter(item => item.status === 'received').length }) : '';
      } catch (error) {
        body.replaceChildren();
        if (request && error.status === 503 && panel.isConnected) {
          // A hold can begin while the request form is open. Refresh local state without resending the request.
          queueMicrotask(() => load('overview'));
        } else message.textContent = t('Outside records unavailable. Continue in the local chart and verify the source separately.');
      } finally {
        busy = false;
        panel.querySelectorAll('button,select').forEach(control => { control.disabled = false; });
      }
    }
    panel.addEventListener('click', event => {
      const button = event.target.closest('[data-outside-action]');
      if (button) load(button.dataset.outsideAction);
    });
    panel.addEventListener('submit', event => {
      if (!event.target.matches('[data-outside-request]')) return;
      event.preventDefault();
      load('review', { reason: { kind: event.target.elements.reason.value } });
    });
    load('overview');
  });
  return `<section class="panel ix-panel ix-outside" data-outside-patient="${h(patient)}">
    <div class="panel-header"><div><h2>${h(t('Records from other hospitals'))}</h2><p class="small muted">${h(t('Outside information is read-only and kept separate from this chart.'))}</p></div>
    <button class="secondary-button" data-outside-action="overview">${h(t('Check local status'))}</button></div>
    <p class="small" role="status"></p><div class="panel-body stack"></div></section>`;
}
