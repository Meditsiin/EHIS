import { t } from './i18n.js';
import { h, r, select, field, inputValue, downloadFile, demoBadge, icon, badge } from './views.js';
import { tallinnDate } from './model.js';
import { systemOf, parseHl7 } from './interop.js';

const issues = item => ['Failed', 'Rejected'].includes(item.status);
const pending = item => ['Pending', 'Queued'].includes(item.status);
const ok = item => ['Accepted', 'Processed'].includes(item.status);
const byTime = (a, b) => Date.parse(a.at) - Date.parse(b.at);
const tabs = { overview: 'Overview', messages: 'Messages', errors: 'Errors and retries', standards: 'Standards' };
const systemName = id => r(systemOf(id)?.label || id);
const openMessage = id => `<button type="button" class="text-button" data-ix-message="${h(id)}">${h(id)}</button>`;
const status = item => badge(item.status, ok(item) ? 'teal' : issues(item) ? 'news-high' : 'amber');
function table(labels, rows) {
  const headers = labels.map(label => h(t(label)));
  return `<div class="table-scroll"><table><thead><tr>${headers.map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(cells => `<tr>${cells.map((cell, index) => `<td data-label="${headers[index]}"><div>${cell}</div></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
const totals = list => ({ successful: list.filter(ok).length, failed: list.filter(issues).length, pending: list.filter(pending).length, retries: list.filter(item => item.retryOf).length });
const ms = item => Number.isFinite(item.processingMs) ? `${item.processingMs} ms` : '—';

// Export only aggregate counts and known configuration codes. Never serialize message objects or error text.
export function diagnosticsReport({ messages, systems }, checks) {
  return {
    format: 'EHIS exchange diagnostics v1', demo: true, redacted: true, totals: totals(messages),
    systems: systems.map(({ id, mode }) => {
      const history = messages.filter(item => item.system === id);
      const measured = history.map(item => item.processingMs).filter(Number.isFinite);
      return { id, mode, ...totals(history), measured: measured.length,
        averageProcessingMs: measured.length ? Math.round(measured.reduce((sum, n) => sum + n, 0) / measured.length * 1000) / 1000 : null };
    }),
    structuralChecks: checks?.map(({ standard, count, errors, unavailable }) => ({ standard, count, issues: errors.length, unavailable })) ?? null,
  };
}

function overview({ messages, systems }, stamp) {
  const count = totals(messages), latest = messages.at(-1);
  const metrics = [['Successful', count.successful], ['Failed or rejected', count.failed], ['Pending', count.pending], ['Last exchange', latest ? stamp(latest.at) : '—']];
  const rows = systems.map(system => ({ ...system, last: messages.findLast(item => item.system === system.id) }))
    .sort((a, b) => Number(Boolean(b.last)) - Number(Boolean(a.last)))
    .map(({ id, mode, last }) => [systemName(id), h(systemOf(id)?.protocol), badge(mode, mode === 'Online' ? 'teal' : mode === 'Off' ? 'neutral' : 'amber'),
      last ? `${stamp(last.at)} · ${status(last)}` : '—']);
  const records = messages.toReversed().flatMap(item => item.records.map(record => [h(record.id), systemName(item.system), stamp(item.at), openMessage(item.id)]));
  return `<dl class="ix-metrics">${metrics.map(([key, value]) => `<div><dt>${h(t(key))}</dt><dd>${value}</dd></div>`).join('')}</dl>
    <div><h3>${h(t('Interface status'))}</h3><p class="small muted">${h(t('Configured demo modes. Last exchange shows activity for this patient only.'))}</p></div>
    ${table(['System', 'Exchange protocol', 'Interface mode', 'Last exchange'], rows)}
    <h3>${h(t('Record provenance'))}</h3>
    ${records.length ? table(['Record ID', 'System', 'Time', 'Message id'], records) : `<p class="empty">${h(t('No linked records for this patient.'))}</p>`}`;
}

function historyFilters(messages) {
  const options = (key, label) => [...new Set(messages.map(item => item[key]))].map(id => [id, label(id)]);
  const filter = (key, title, all, choices) => field(title, select(`ix-history-${key}`, title, [['', h(t(all))], ...choices], '', 'data-native-select'));
  return `<div class="ix-history-filters">
    ${filter('system', 'System', 'All systems', options('system', systemName))}
    ${filter('status', 'Status', 'All statuses', options('status', id => h(t(id))))}
    ${filter('direction', 'Direction', 'All directions', [['in', h(t('Inbound'))], ['out', h(t('Outbound'))]])}
    ${field('From date', '<input type="date" id="ix-history-from"/>')}${field('To date', '<input type="date" id="ix-history-to"/>')}
    <button class="text-button" type="button" data-ix-reset>${h(t('Clear filters'))}</button>
  </div><div class="stack" data-ix-history></div>`;
}

function filterHistory(root, messages, stamp) {
  const value = key => inputValue(root.querySelector(`#ix-history-${key}`));
  const from = value('from'), to = value('to'), system = value('system'), direction = value('direction'), state = value('status');
  const results = root.querySelector('[data-ix-history]');
  const invalid = root.querySelector('.ix-history-filters input:invalid');
  if (invalid) {
    results.textContent = invalid.validationMessage;
    return;
  }
  if (from && to && from > to) {
    results.textContent = t('The start date must be on or before the end date.');
    return;
  }
  const filtered = messages.filter(item => (!system || item.system === system) && (!direction || item.direction === direction)
    && (!state || item.status === state) && (!from || tallinnDate(item.at) >= from) && (!to || tallinnDate(item.at) <= to));
  const rows = filtered.toReversed().map(item => [`${stamp(item.at)}<br/>${openMessage(item.id)}`, h(t(item.direction === 'in' ? 'Inbound' : 'Outbound')),
    systemName(item.system), `${r(item.documentLabel || item.label)}${item.retryOf ? `<div class="small">${h(t('Retry of'))} ${openMessage(item.retryOf)}</div>` : ''}`,
    status(item), ms(item)]);
  results.innerHTML = `<span class="small muted" role="status">${h(t('Messages shown: {shown} of {total}', { shown: filtered.length, total: messages.length }))}</span>`
    + (rows.length ? table(['Time', 'Direction', 'System', 'Message', 'Status', 'Local processing'], rows) : `<p class="empty">${h(t('No matching messages.'))}</p>`);
}

function errorsAndRetries(messages, stamp) {
  const history = messages.filter(item => issues(item) || pending(item) || item.retryOf);
  if (!history.length) return `<p class="empty">${h(t('No errors or retries for this patient.'))}</p>`;
  const retried = new Set(history.map(item => item.retryOf));
  const rows = history.toReversed().map(item => [`${stamp(item.at)}<br/>${openMessage(item.id)}`,
    `${systemName(item.system)}<br/>${r(item.documentLabel || item.label)}`,
    `${status(item)}${item.reason ? `<div class="small">${r(item.reason)}</div>` : ''}`,
    item.retryOf ? `${h(t('Retry of'))} ${openMessage(item.retryOf)}` : '—',
    item.status === 'Failed' && item.direction === 'out' && !retried.has(item.id) ? `<button type="button" class="secondary-button" data-ix-message="${h(item.id)}">${h(t('Review and retry'))}</button>` : '']);
  return `<p class="small muted">${h(t('Each attempt is logged separately. Retries are manual.'))}</p>`
    + table(['Time', 'Message', 'Status', 'Retry history', 'Action'], rows);
}

const fhirFields = {
  Patient: ['name', 'identifier'], Encounter: ['status', 'class'], Condition: ['code'],
  Observation: ['status', 'code'], MedicationRequest: ['status', 'intent', 'medicationCodeableConcept'],
  DiagnosticReport: ['status', 'code'], DocumentReference: ['status', 'content'],
};
export function checkFhir(type, data, patientId) {
  const errors = [];
  if (type !== 'Patient' && (data?.resourceType !== 'Bundle' || !Array.isArray(data.entry))) return { count: 0, errors: [`${type} · Bundle.entry`] };
  const resources = type === 'Patient' ? [data] : data.entry.map(entry => entry.resource);
  resources.forEach((item, index) => {
    const missing = fhirFields[type].filter(key => !item?.[key] || (Array.isArray(item[key]) && !item[key].length));
    if (item?.resourceType !== type) missing.push('resourceType');
    if (!item?.id || (type === 'Patient' && item.id !== patientId)) missing.push('id');
    if (type !== 'Patient' && item?.subject?.reference !== `Patient/${patientId}`) missing.push('subject.reference');
    if (missing.length) errors.push(`${type} #${index + 1} · ${missing.join(', ')}`);
  });
  return { count: resources.length, errors };
}

export function checkHl7(text) {
  const missing = [];
  try {
    const parsed = parseHl7(text);
    if (!parsed.type) missing.push('MSH-9');
    if (!parsed.control) missing.push('MSH-10');
    if (!parsed.first('MSH')[11]) missing.push('MSH-12');
    if (!parsed.first('PID')?.[3]?.split('^')[0]) missing.push('PID-3');
    const required = { ADT: ['PV1'], ORM: ['ORC', 'OBR'], ORU: ['OBR', 'OBX'] };
    for (const segment of required[parsed.type.split('^')[0]] || []) if (!parsed.first(segment)) missing.push(segment);
  } catch { missing.push('HL7 · MSH'); }
  return missing;
}

function checkCda(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'ClinicalDocument' || doc.documentElement.namespaceURI !== 'urn:hl7-org:v3') return ['ClinicalDocument · XML'];
  return ['id[root]', 'code[code]', 'title', 'effectiveTime[value]', 'recordTarget patientRole id[root]', 'author', 'custodian', 'component structuredBody section']
    .filter(selector => !doc.documentElement.querySelector(`:scope > ${selector}`));
}

function exportPaths(record) {
  const id = encodeURIComponent(record.patient.id);
  return {
    fhir: Object.keys(fhirFields).map(type => ({ type, path: `fhir/${type}${type === 'Patient' ? '/' : '?patient='}${id}` })),
    cda: (record.dischargeDocuments || []).filter(item => !item.external && item.kind === 'epicrisis' && item.status === 'Signed')
      .map(item => ({ path: `discharge-documents/${encodeURIComponent(item.id)}/cda`, at: item.signedAt })),
    hl7: `patients/${id}/hl7`,
  };
}

async function validateExports(app, paths, patientId, active) {
  const result = standard => ({ standard, count: 0, errors: [], unavailable: 0 });
  const fhir = result('FHIR R4'), hl7 = result('HL7 v2'), cda = result('HL7 CDA');
  for (const { path, type } of paths.fhir) {
    if (!active()) return;
    try {
      const checked = checkFhir(type, await app.api(path), patientId);
      fhir.count += checked.count;
      fhir.errors.push(...checked.errors);
    } catch { fhir.unavailable++; }
  }
  if (!active()) return;
  try {
    const { messages } = await app.api(paths.hl7);
    for (const item of messages.filter(item => item.type !== 'ASCII report')) {
      const missing = checkHl7(item.text);
      hl7.count++;
      if (missing.length) hl7.errors.push(`${item.type} #${hl7.count} · ${missing.join(', ')}`);
    }
  } catch { hl7.unavailable++; }
  for (const { path } of paths.cda) {
    if (!active()) return;
    try {
      const missing = checkCda(await (await app.fetchExport(path)).text());
      cda.count++;
      if (missing.length) cda.errors.push(`CDA #${cda.count} · ${missing.join(', ')}`);
    } catch { cda.unavailable++; }
  }
  return [fhir, hl7, cda];
}

function validationResults(checks) {
  return table(['Exchange standard', 'Checked', 'Missing or invalid fields'], checks.map(({ standard, count, errors, unavailable }) =>
    [standard, count, `${unavailable ? `<p>${h(t('Unavailable exports: {count}', { count: unavailable }))}</p>` : ''}
    ${errors.length ? errors.map(error => `<div>${h(error)}</div>`).join('') : count && !unavailable ? badge('Passed', 'teal') : '—'}`]));
}

function standards(paths, stamp) {
  return `<div class="spread wrap"><h3>${h(t('Structural checks'))}</h3>
    <button type="button" class="secondary-button" data-ix-validate>${h(t('Check exports'))}</button></div>
    <p class="small muted">${h(t('Checks selected fields and patient references in local exports. Full conformance requires a standards validator.'))}</p>
    <div data-ix-checks role="status"></div>
    <h3>FHIR R4</h3><div class="row wrap">${paths.fhir.map(({ path, type }) => `<a class="text-button" href="/api/ehr/${h(path)}" target="_blank" rel="noopener">${h(t('FHIR resource {type}', { type }))}</a>`).join('')}</div>
    <h3>HL7 CDA</h3><div class="row wrap">${paths.cda.map(({ path, at }) => `<a class="text-button" href="/api/ehr/${h(path)}" download>${h(t('Discharge summary as HL7 CDA'))} · ${stamp(at)}</a>`).join('') || `<p class="small muted">${h(t('A signed discharge summary can be exported as HL7 CDA.'))}</p>`}</div>
    <details id="ix-hl7"><summary>${h(t('Generated HL7 messages (demo, not sent)'))}</summary><div id="ix-hl7-list"><p class="small muted">${h(t('Loading…'))}</p></div></details>`;
}

export function mountDiagnostics(root, app) {
  const record = app.record(), patientId = record.patient.id, paths = exportPaths(record);
  const active = () => root.isConnected && app.state.patientId === patientId;
  let data, checks;
  root.innerHTML = `<div class="panel-header"><div class="row wrap"><h2>${h(t('Technical details'))}</h2>${demoBadge()}</div>
    <div class="row wrap"><button type="button" class="text-button" data-ix-refresh>${icon('refresh')}${h(t('Refresh'))}</button>
    <button type="button" class="secondary-button" data-ix-report disabled>${h(t('Download redacted report'))}</button></div></div>
    <div class="panel-body stack"><div class="segmented" role="group" aria-label="${h(t('Technical details'))}">${Object.entries(tabs).map(([id, label]) => `<button type="button" data-ix-tab="${id}" aria-pressed="${id === 'overview'}">${h(t(label))}</button>`).join('')}</div>
    <div data-ix-content></div></div>`;
  const body = root.querySelector('[data-ix-content]'), report = root.querySelector('[data-ix-report]'), refresh = root.querySelector('[data-ix-refresh]');
  function show(tab) {
    root.querySelectorAll('[data-ix-tab]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.ixTab === tab)));
    for (const panel of body.children) panel.hidden = panel.dataset.ixPane !== tab;
  }
  async function load() {
    report.disabled = refresh.disabled = true;
    body.innerHTML = `<p role="status">${h(t('Loading…'))}</p>`;
    try {
      const result = await app.api(`patients/${encodeURIComponent(patientId)}/exchange-diagnostics`);
      if (!active()) return;
      data = result;
      data.messages.sort(byTime);
      const panes = { overview: overview(data, app.stamp), messages: historyFilters(data.messages), errors: errorsAndRetries(data.messages, app.stamp), standards: standards(paths, app.stamp) };
      body.innerHTML = Object.entries(panes).map(([tab, html]) => `<div class="stack" data-ix-pane="${tab}" hidden>${html}</div>`).join('');
      filterHistory(root, data.messages, app.stamp);
      checks = null;
      show(root.querySelector('[data-ix-tab][aria-pressed=true]').dataset.ixTab);
      report.disabled = false;
    } catch (error) {
      body.textContent = t(error.message);
    } finally { refresh.disabled = false; }
  }
  root.addEventListener('change', event => {
    if (event.target.closest('.ix-history-filters')) filterHistory(root, data.messages, app.stamp);
  });
  root.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button || !active()) return;
    if (button === refresh) return load();
    if (button.dataset.ixTab) return show(button.dataset.ixTab);
    if (button === report) return downloadFile('exchange-diagnostics.json', JSON.stringify(diagnosticsReport(data, checks), null, 2), 'application/json');
    if (button.hasAttribute('data-ix-reset')) {
      root.querySelectorAll('.ix-history-filters input, .ix-history-filters select').forEach(input => {
        input.value = '';
        input.setCustomValidity('');
      });
      filterHistory(root, data.messages, app.stamp);
    }
    if (button.hasAttribute('data-ix-validate')) {
      const output = root.querySelector('[data-ix-checks]');
      button.disabled = refresh.disabled = report.disabled = true;
      output.textContent = t('Checking exports…');
      try {
        checks = await validateExports(app, paths, patientId, active);
        if (active()) output.innerHTML = validationResults(checks);
      } finally { button.disabled = refresh.disabled = report.disabled = false; }
    }
  });
  load();
}
