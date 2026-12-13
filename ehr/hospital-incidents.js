import { t, localeTag } from './i18n.js';
import { footer, h } from './views.js';
import { securityTitle } from './security.js';

const labels = {
  quarantine: 'Isolate hospital', notify: 'Record notice', acknowledge: 'Record receipt',
  review: 'Record clinical review', confirm: 'Confirm compromise', dismiss: 'Rule out compromise',
  clearance: 'Resume exchange', recover: 'Record recovery review', approve: 'Approve replacement',
};
const guidance = {
  quarantine: 'Exchange with this hospital will stop here. Notify partner hospitals separately through an agreed independent channel.',
  notify: 'Send the notice through the agreed independent channel first. Record its delivery reference here.',
  acknowledge: 'Confirm that this hospital acknowledged the notice through an independent channel.',
  review: 'Reference the clinical lead’s assessment of outside records, related care decisions and any follow-up.',
  confirm: 'The original hospital identity will remain isolated. A replacement must be reviewed before exchange can resume.',
  dismiss: 'Use only when an investigation has ruled out compromise. Exchange stays suspended until a separate clearance decision.',
  clearance: 'Reference the authorization to resume exchange with the original identity after a false alarm.',
  recover: 'Reference the independent recovery assessment for the new hospital identity shown here.',
  approve: 'Reference the readmission decision. Only the reviewed replacement will resume exchange.',
};
const label = key => h(t(key));
const when = at => at ? h(new Intl.DateTimeFormat(localeTag(), { timeZone: 'Europe/Tallinn', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))) : '—';
const decision = item => `<span class="exchange-evidence">${h(item.reference)} · ${h(item.by)} · ${when(item.at)}</span>`;

export function renderExchange(data, locked, { table, tiles, panel }) {
  if (!data) return `<p class="empty">${label('Loading…')}</p>`;
  const { peers, incidents, events } = data;
  const open = incidents.filter(item => !item.closed);
  const control = (action, id, partner = '') => `<button type="button" class="secondary-button" data-incident-action="${action}" data-id="${h(id)}" data-partner="${h(partner)}" ${locked ? 'disabled' : ''}>${label(labels[action])}</button>`;
  const outstanding = open.reduce((sum, item) => sum + item.contacts.filter(site => !site.acknowledge).length, 0);
  const hold = data.exchangeHeld ? `<p class="feedback" role="status">${label('Hospital exchange is on hold.')} ${label('Check restrictions before restarting without EHR_EXCHANGE_HOLD. Local care remains available.')}</p>` : '';
  const summary = hold + tiles([
    ['Partner hospitals', peers.length], ['Isolated', peers.filter(p => p.quarantined).length, peers.some(p => p.quarantined) ? 'bad' : ''],
    ['Failed pulls', peers.filter(p => p.failed && !p.quarantined).length], ['Open incidents', open.length],
    ['Awaiting receipt', outstanding, outstanding ? 'bad' : ''],
  ]);
  const roster = table(['Hospital', 'Exchange status', 'Last successful pull', ''], peers.map(peer => {
    const status = peer.quarantine?.originalPeerId ? 'Awaiting readmission' : peer.quarantined ? 'Isolated'
      : data.exchangeHeld ? 'Exchange on hold' : peer.failed ? 'Last pull failed' : peer.lastPullAt ? 'Last pull succeeded' : 'No pull recorded';
    return `<tr><td><strong>${h(peer.name)}</strong><br><code>${h(peer.id)}</code></td><td class="${peer.quarantined || peer.failed ? 'ops-fail' : ''}">${label(status)}</td>
      <td>${when(peer.lastPullAt)}</td><td>${peer.quarantined ? when(peer.quarantine.at) : control('quarantine', peer.id)}</td></tr>`;
  }), 'No partner hospitals configured.');
  const routing = { core: 'Core hospitals', fallback: 'Fallback to all hospitals', everyone: 'All hospitals' };
  const last = `<p class="small muted ops-endpoints">${label('Updated')} ${when(data.updatedAt)} · ${label('Last routing mode')} — ${data.routedAt ? label(routing[data.mode]) : label('No pull recorded')}</p>`;
  const cases = open.map(item => {
    const contacts = table(['Hospital', 'Notice', 'Receipt'], item.contacts.map(site =>
      `<tr><td>${h(site.name)}</td><td>${site.notify ? decision(site.notify) : control('notify', item.id, site.id)}</td>
        <td>${site.acknowledge ? decision(site.acknowledge) : site.notify ? control('acknowledge', item.id, site.id) : '—'}</td></tr>`));
    const steps = ['review', 'confirm', 'dismiss', 'recover'].filter(action => item[action]).map(action =>
      `<div><strong>${label(labels[action])}</strong> ${decision(item[action])}</div>`).join('');
    const ready = item.review && item.contacts.every(site => site.acknowledge);
    const actions = [];
    if (!item.review) actions.push(control('review', item.id));
    if (!item.confirm && !item.dismiss) actions.push(control('confirm', item.id), control('dismiss', item.id));
    const current = peers.some(peer => peer.id === item.peerId);
    if (item.dismiss && ready && current) actions.push(control('clearance', item.id));
    if (item.confirm && ready && !current) {
      for (const peer of peers.filter(peer => peer.quarantine?.originalPeerId === item.peerId)) {
        actions.push(`<span>${h(peer.name)} · <code>${h(peer.id)}</code></span>`,
          control(item.recover?.replacementId === peer.id ? 'approve' : 'recover', item.id, peer.id));
      }
    }
    const impact = t('At isolation, {charts} charts had cached records and {subscriptions} active subscriptions shared local updates.', { charts: item.impact.cachedCharts, subscriptions: item.impact.subscriptions });
    return `<article class="exchange-case"><h3>${h(item.name)} · ${h(item.opened.reference)}</h3>
      <p class="muted small"><code>${h(item.peerId)}</code> · ${h(item.opened.by)} · ${when(item.opened.at)}</p>
      <p>${h(impact)}</p>${contacts}${steps}
      ${item.confirm ? `<p>${label('Keep the original identity isolated. Complete replacement through the membership or pairing procedure before approving readmission.')}</p>` : ''}
      <div class="row wrap">${actions.join('')}</div></article>`;
  }).join('');
  const history = table(['Hospital', 'Incident reference', 'Outcome', 'Decision'], incidents.filter(item => item.closed).map(item =>
    `<tr><td>${h(item.name)}</td><td>${h(item.opened.reference)}</td><td>${label(item.approve ? 'Replacement approved' : 'False alarm cleared')}</td><td>${decision(item.closed)}</td></tr>`), 'No closed incidents.');
  const log = table(['Time', 'Hospital', 'Security event'], events.map(entry =>
    `<tr><td>${when(entry.at)}</td><td>${h(entry.name || '—')}</td><td>${securityTitle({ action: entry.kind })}</td></tr>`), 'No exchange security events.');
  return `<div class="exchange-monitor">${panel('Hospital exchange', summary + last + roster)}
    ${panel('Open incidents', cases || `<p class="empty">${label('No open incidents.')}</p>`, 'Contact each hospital separately. This register records notices and receipts without sending them.')}
    ${panel('Exchange security events', log, 'Latest 20 events. See the audit log for the full history.')}
    ${panel('Recent decisions', history)}</div>`;
}

export function incidentDialog(app, data, { incidentAction: action, id, partner }) {
  const item = data.incidents.find(entry => String(entry.id) === id);
  const site = action === 'quarantine' ? data.peers.find(peer => peer.id === id)
    : action === 'notify' || action === 'acknowledge' ? item?.contacts.find(peer => peer.id === partner)
    : partner ? data.peers.find(peer => peer.id === partner) : item && { name: item.name, id: item.peerId };
  if (!site || !Object.hasOwn(labels, action)) return;
  const notice = action === 'notify' ? `<label class="field">${label('Suggested notice')}<textarea readonly rows="4">${h(t('We suspended exchange with {hospital} at {time} UTC. Please assess the impact locally and confirm receipt through the agreed channel.', { hospital: item.name, time: new Date(item.opened.at).toISOString().slice(0, 19).replace('T', ' ') }))}</textarea></label>` : '';
  app.openDialog(labels[action], `<form id="hospital-decision" class="note-form">
    <strong>${h(site.name)} · <code>${h(site.id)}</code></strong>
    <p>${label(guidance[action])}</p>${notice}
    <label class="field">${label(action === 'quarantine' ? 'Incident reference' : 'Decision reference')}
      <input name="reference" required maxlength="120" autocomplete="off" />
      <small>${label('Enter a non-sensitive reference only. Exclude patient information.')}</small></label>
    <div class="dialog-error" role="alert" hidden></div></form>`, footer('hospital-decision', labels[action]), 'Hospital exchange');
  const form = app.dialog.querySelector('#hospital-decision');
  const problem = form.querySelector('[role=alert]');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const reference = form.elements.reference.value.trim();
    if (!reference || form.ariaBusy === 'true') return;
    form.ariaBusy = 'true';
    try {
      if (action === 'quarantine' || action === 'clearance') {
        await app.api(`admin/sync/peers/${site.id}/${action}`, { reference, ...(action === 'clearance' && { quarantinedAt: item.opened.at }) });
      } else {
        const key = ['notify', 'acknowledge'].includes(action) ? 'contactId' : 'replacementId';
        await app.api(`admin/hospital-incidents/${id}`, { action, reference, ...(partner && { [key]: partner }) });
      }
      if (form.isConnected) app.closeDialog();
      app.refresh();
    } catch (error) {
      problem.textContent = t(error.message);
      problem.hidden = false;
      form.ariaBusy = 'false';
    }
  });
}
