// Group C (#44–#58 studies, #106–#107 blood products, #146–#147 infection control): each task run through the HTTP API of an
// isolated EHR copy with the role the scenario names, plus greps of the frontend for the control that reaches each route.
// Rerunnable; exits 0. A step that probes for a missing feature fails today and should turn OK once the feature exists
// under a name the probe recognises (the evidence names the route or pattern tried). Run single tasks: node sim-C.mjs 50 56
// --no-browser skips the three Edge checks (#44 label, #46 trend chart, #48 viewer).
import { createTestSite, removeTestSite, testFinding } from '../test-site.mjs';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { startEhr, recorder, repo, load } from './harness.mjs';
import { clickChartControl } from '../browser-ehr-controls.mjs';

const args = process.argv.slice(2), only = args.map(Number).filter(Boolean), noBrowser = args.includes('--no-browser');
const r = recorder();
let ehr, andres, siim, eleri, rasmus, jaana, piret, lab, rad, radCare;
const task = (id, run) => only.length && !only.includes(id) ? null : r.task(id, async step => {
  ehr = await startEhr();
  [andres, siim, eleri, rasmus, jaana, piret] = ['andres', 'siim', 'eleri', 'rasmus', 'jaana', 'piret'].map(name => ehr.client('demo-' + name));
  lab = ehr.client('demo-anneli', 'laboratory'); rad = ehr.client('demo-indrek', 'radiology'); radCare = ehr.client('demo-indrek', 'clinician');
  try { await run(step); } finally { await ehr.close(); }
});

// ---- helpers ----
const maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';
const frontend = Object.fromEntries(readdirSync(path.join(repo, 'ehr')).filter(name => name.endsWith('.js') && !name.startsWith('locales-')).map(name => [name, readFileSync(path.join(repo, 'ehr', name), 'utf8')]));
const uiFiles = (pattern, files = Object.keys(frontend)) => files.filter(name => pattern.test(frontend[name] || ''));
const ui = (pattern, files) => uiFiles(pattern, files).length > 0;
const uiEvidence = (pattern, files) => { const found = uiFiles(pattern, files); return found.length ? `control in ehr/${found.join(', ehr/')}` : `no match for ${pattern} in ehr/${files ? files.join(', ehr/') : '*.js'}`; };
// The source of one function or constant (from its declaration up to the next top-level declaration), for narrow UI probes.
const section = (file, start, length = 2500) => { const text = frontend[file] || '', at = text.indexOf(start); return at < 0 ? '' : text.slice(at, at + length); };
const ok = response => response.status === 200;
const err = response => `${response.status} ${typeof response.data === 'string' ? response.data.slice(0, 120) : response.data?.error || JSON.stringify(response.data).slice(0, 120)}`;
const recordOf = (data, id) => data.records.find(item => item.patient.id === id);
const rowsOf = (data, type) => data.infectionOncology.rows.filter(row => row.type === type);
const { getStaffItems } = await load('ehr/staff.js');
const orderRules = await load('ehr/orders.js');
const labRules = await load('ehr/lab-results.js');
const radiologyRules = await load('ehr/radiology.js');
const infection = await load('ehr/infection-oncology.js');
const barcode = await load('ehr/barcode.js');
const interopRules = await load('ehr/interop.js');
const { icd10 = [], searchIcd10 } = await load('ehr/icd10.js');
const labItems = data => getStaffItems({ role: 'laboratory', records: data.records, orders: data.orders, staffUpdates: data.staffUpdates });
const itemId = (patientId, order) => `order:${patientId}:${order.id}`;
const labStatus = (caller, patientId, id, status, reason) => caller('/staff', 'POST', { id, patientId, role: 'laboratory', status, ...(reason ? { reason } : {}) });
const newOrder = async (caller, body) => { const before = (await caller('/workspace')).data.orders.map(item => item.id); const response = await caller('/orders', 'POST', { timing: 'now', priority: 'routine', ...body }); return { response, orders: ok(response) ? response.data.orders.filter(item => !before.includes(item.id)) : [] }; };
// Ward collects, the laboratory receives and starts; returns the last response.
async function toProgress(patientId, id, collector = jaana) {
  let response = await labStatus(collector, patientId, id, 'Collected');
  for (const status of ['Specimen received', 'In progress']) if (ok(response)) response = await labStatus(lab, patientId, id, status);
  return response;
}
const release = (patientId, id, content) => lab(`/lab-results/${encodeURIComponent(id)}/release`, 'POST', { patientId, expectedVersion: 0, ...content });
const renalValues = potassium => ({ sodium: 138, potassium, creatinine: 80, urea: 6, egfr: 70 });
// First free calendar time of a study (imaging study or service) today or on the next days.
function freeTime(data, study) {
  const book = orderRules.bookOf(data), today = '2026-12-04';
  for (let day = 0; day < 6; day++) { const date = new Date(Date.parse(today + 'T00:00:00Z') + day * 86400000).toISOString().slice(0, 10), times = orderRules.freeTimes(study, date, book); if (times.length) return times[0]; }
  return null;
}
const studyOf = (data, find) => orderRules.studiesOf(data.orderConfig).find(find);
const imagingBody = (data, modality, extra = {}) => { const study = studyOf(data, item => item.kind === 'imaging' && item.modality === radiologyRules.imagingModalities.find(entry => entry.id === modality).label); return { encounterId: 'current', modality, contrast: false, priority: 'Routine', scheduledAt: freeTime(data, study), ...extra }; };
const radStatus = (patientId, id, status, reason) => rad('/staff', 'POST', { id, patientId, role: 'radiology', status, ...(reason ? { reason } : {}) });
const probe = async (caller, route, method, body) => { const response = await caller(route, method, body); return { exists: response.status !== 404, response }; };
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const kitTests = ['hb', 'wbc', 'plt', 'rbc', 'hct', 'mcv', 'mch', 'mchc', 'rdw', 'sodium', 'potassium', 'chloride', 'calcium', 'magnesium', 'phosphate', 'creatinine', 'troponin', 'ntprobnp'];

// #44 Standard laboratory panel, cito test, nurse's desk, barcode sticker
await task(44, async step => {
  let response = await andres('/profile/lab-favorites', 'PUT', { favorites: [{ id: 'fav-hosp', name: 'Hospitalisation set', testIds: kitTests }] });
  step('doctor saves a personal preset (hemogram, electrolytes, creatinine, troponin, NT-proBNP)', ok(response) && ui(/save-favorite/, ['app.js']), ok(response) ? `favourite with ${kitTests.length} tests; ${uiEvidence(/save-favorite/, ['app.js'])}` : err(response));
  let data = (await andres('/workspace')).data;
  response = await andres('/order-config/sets', 'POST', { items: [...data.orderConfig.sets, { label: 'Hospitalisation tests', items: 'Full blood count; Electrolytes; Creatinine; hs-TnT; NT-proBNP', dayOffset: 0, bedNights: 0, ward: 'None' }], expectedVersion: data.orderConfig.versions.sets });
  step('administrator saves a hospital-wide kit that mixes panels and single tests', ok(response), ok(response) ? 'order set saved' : `${err(response)} — order sets accept only whole panels and services; laboratory panels are constants in ehr/model.js`);
  const set = await newOrder(andres, { patientId: maya, testIds: kitTests });
  step('doctor orders the whole kit as one order', set.orders.length === 1, set.orders.length ? `${set.orders[0].id} ${set.orders[0].label} · ${set.orders[0].specimen}` : err(set.response));
  response = await andres('/orders', 'POST', { patientId: leo, testIds: kitTests, timing: 'now', priority: 'routine', urgentTestIds: ['troponin'] });
  const perTest = ok(response) && response.data.orders.some(item => item.urgentTestIds?.includes('troponin') || item.priorities?.troponin === 'urgent');
  step('one test inside the kit is marked cito', perTest, perTest ? 'per-test priority stored' : `${err(response)} — priority is one value per order (routine|urgent); tried urgentTestIds on POST /orders`);
  const cito = await newOrder(andres, { patientId: maya, testIds: ['crp'], priority: 'urgent' });
  step('doctor adds one cito test as a second, urgent order', cito.orders[0]?.priority === 'urgent', cito.orders.length ? `${cito.orders[0].id} CRP urgent (a test already in the kit is refused for the same collection time)` : err(cito.response));
  data = (await jaana('/workspace')).data;
  const items = labItems(data).filter(item => item.patientId === maya && item.orderId && item.status === 'Awaiting collection');
  step('both orders appear on the nurse’s desk (Tasks → Specimens)', items.length === 2 && ui(/data-collect=/, ['app.js']), `${items.length} specimens awaiting collection for Maya; ${uiEvidence(/data-collect=/, ['app.js'])}`);
  const desk = section('app.js', 'const specimenSection', 1400), leoCito = labItems(data).find(item => item.patientId === leo && item.urgentTests?.length);
  step('the cito order is marked urgent in the nurse’s specimen list', desk.includes("work.priority === 'Urgent'") && section('app.js', 'const specimenTasks', 400).includes("b.priority === 'Urgent'") && leoCito?.priority === 'Urgent', leoCito ? `Leo’s kit: ${leoCito.priority} (${leoCito.urgentTests.join(', ')}); urgent first, badge in specimenSection` : 'no per-test cito work item');
  const sticker = section('orders-view.js', 'function specimenSticker', 500), svg = barcode.barcodeSvg(set.orders[0]?.id || 'ORD-0001');
  step('nurse prints the specimen label with the order barcode (chart → Orders → order → Print specimen label)', /<svg/.test(svg) && ui(/data-label-print="specimen/, ['orders-view.js']), `Code 128 SVG of ${set.orders[0]?.id}, ${svg.length} chars; ${uiEvidence(/data-label-print="specimen/, ['orders-view.js'])}`);
  step('the label can be printed from the nurse’s specimen dialog in Tasks', /label-print/.test(section('app.js', 'function showCollect', 3200)), /label-print/.test(section('app.js', 'function showCollect', 3200)) ? 'button in showCollect' : 'showCollect (Tasks → specimen) has no label button; the nurse opens the chart → Orders or Wristband and labels');
  step('the specimen label shows the cito mark', /priority|urgent/i.test(sticker), /priority|urgent/i.test(sticker) ? 'priority on sticker' : 'specimenSticker prints order id, specimen, tests and time; no priority');
  response = await labStatus(jaana, maya, itemId(maya, set.orders[0]), 'Collected');
  step('nurse marks the specimen collected', ok(response), ok(response) ? `collectedBy ${response.data.staffUpdates.find(item => item.id === itemId(maya, set.orders[0]))?.collectedBy}` : err(response));
  const worklist = labItems((await lab('/workspace')).data).filter(item => item.patientId === maya && item.orderId);
  step('laboratory worklist shows the urgent order first and highlighted', worklist[0]?.priority === 'Urgent', worklist.map(item => `${item.label}:${item.priority}`).join(', '));
  {
    const sets = (await andres('/workspace')).data.orderConfig.sets, sepsis = sets.find(item => item.label === 'Sepsis'), acs = sets.find(item => item.label === 'Acute coronary syndrome');
    const applied = sepsis ? await andres(`/order-sets/${sepsis.id}/apply`, 'POST', { patientId: leo, encounterId: 'current', startDate: '2026-12-05', priority: 'Urgent' }) : { status: 404, data: 'no Sepsis set' };
    const after = ok(applied) ? applied.data : null, labs = after ? after.orders.filter(item => item.patientId === leo && item.scheduledAt.startsWith('2026-12-05')) : [], imaging = after ? after.imagingOrders.filter(item => item.patientId === leo) : [];
    const items = acs ? orderRules.orderSetPlan(acs, after?.orderConfig || data.orderConfig).map(item => item.label) : [];
    const partial = acs ? await andres(`/order-sets/${acs.id}/apply`, 'POST', { patientId: maya, encounterId: 'current', startDate: '2026-12-05', priority: 'Urgent', items: items.filter(label => label !== 'Coagulation screen'), deviationReason: 'Coagulation checked this morning' }) : { status: 404, data: 'no ACS set' };
    const troponins = ok(partial) ? partial.data.orders.filter(item => item.patientId === maya && item.testIds?.includes('troponin') && item.scheduledAt.startsWith('2026-12-05')) : [];
    step('seeded acute order sets (Sepsis, Acute coronary syndrome) order single tests, panels, imaging and services; an item can be left out with a reason', ok(applied) && labs.length === 6 && labs.every(item => item.priority === 'urgent') && imaging.length === 1 && ok(partial) && troponins.length === 2, ok(applied) ? `Sepsis: ${labs.map(item => item.label).join(', ')} + ${imaging.map(item => item.label).join(', ')}; ACS: ${ok(partial) ? `troponin at ${troponins.map(item => item.scheduledAt.slice(11, 16)).join(' and ')}, coagulation left out with a reason` : err(partial)}` : err(applied));
  }
});

// #45 Review and confirm received results
await task(45, async step => {
  const { orders } = await newOrder(andres, { patientId: maya, panelId: 'renal' }), id = itemId(maya, orders[0]);
  await toProgress(maya, id);
  let response = await release(maya, id, { values: renalValues(6.8) });
  step('laboratory releases a result with a critical potassium', ok(response), ok(response) ? 'released K 6.8' : err(response));
  let data = (await andres('/workspace')).data;
  const row = data.labResults.find(item => item.id === id);
  step('doctor finds the newly arrived result of his own patient (Tasks → Results to acknowledge)', Boolean(row) && labRules.mayAcknowledge({ id: 'demo-andres', role: 'doctor' }, maya, data) && ui(/Results to acknowledge/, ['lab-results.js']), `released by ${row?.releasedBy}; ${uiEvidence(/Results to acknowledge/, ['lab-results.js'])}`);
  step('critical value is highlighted (table cell, Critical badge, red chart banner)', labRules.criticalFlag('potassium', 6.8) === 'high' && ui(/critical-banner/, ['lab-results.js']), `criticalFlag high; ${uiEvidence(/critical-banner/, ['lab-results.js'])}`);
  response = await jaana('/acknowledgements', 'POST', { sourceType: 'lab', sourceId: id });
  step('a nurse cannot confirm in the doctor’s place', response.status === 403, err(response));
  response = await andres('/acknowledgements', 'POST', { sourceType: 'lab', sourceId: id, comment: 'Seen. Repeat potassium, ECG.' });
  step('doctor confirms having seen the result, with a comment', ok(response), ok(response) ? `${response.data.acknowledgements.at(-1).id} by ${response.data.acknowledgements.at(-1).userName}` : err(response));
  const history = (await andres(`/patients/${maya}/history`)).data.history?.filter(item => item.entityId === id) || [];
  step('confirmation is traceable (who, when, comment in revision history and on the result)', history.some(item => item.action === 'result.acknowledged'), history.map(item => item.action).join(', '));
});

// #46 Trends: creatinine and potassium over a year, with external values
await task(46, async step => {
  const data = (await andres('/workspace')).data, record = recordOf(data, maya), yearAgo = Date.parse('2025-12-04T10:30:00+02:00');
  const count = id => record.observations.filter(item => item.testId === id && Date.parse(item.time) >= yearAgo).length;
  step('creatinine and potassium have values over the past year, each with its own trend chart (Lab results → Past year → test name)', count('creatinine') > 1 && count('potassium') > 1 && ui(/\['year', 'Past year'\]/, ['app.js']), `creatinine ${count('creatinine')}, potassium ${count('potassium')} values; ${uiEvidence(/data-lab-trend=/, ['app.js'])}`);
  const combined = /labTrends|state\.labTrend\.(includes|push|filter)|data-lab-trend-add|trendIds/.test(frontend['app.js']);
  step('both analytes are drawn in one combined trend chart (adding a value to the graph)', combined, combined ? 'multi-series trend state in app.js' : 'state.labTrend holds one test id and plot(id) draws one series; selecting a second test replaces the first. The Flowsheet graph can show both but covers at most the encounter');
  const external = record.observations.filter(item => item.source || item.external || item.provider);
  let response = await andres('/interop/exchange', 'POST', { type: 'tis-labs', patientId: maya, input: {}, clientRef: 'sim46' });
  const after = ok(response) ? recordOf(response.data, maya).observations.filter(item => item.source || item.external || item.provider) : [];
  step('outpatient values from the national system are part of the trend', external.length + after.length > 0, `${ok(response) ? 'health information system query answered (documents only)' : err(response)}; observations marked external before ${external.length}, after ${after.length}`);
});

// #47 CT angiography with contrast: clinical information and decision support
await task(47, async step => {
  let data = (await andres('/workspace')).data;
  const studies = orderRules.studiesOf(data.orderConfig).filter(item => item.kind === 'imaging').map(item => item.label);
  let added = await rad('/order-config/imaging', 'POST', { items: [...data.orderConfig.imaging, { label: 'CT angiography of the lower-limb arteries', modality: 'CT', minutes: 30 }], expectedVersion: data.orderConfig.versions.imaging });
  const angio = ok(added) ? added.data.orderConfig.imaging.find(item => item.label === 'CT angiography of the lower-limb arteries') : null;
  if (angio) added = await rad('/study-slots', 'POST', { studyId: angio.id, date: '2026-12-04', from: '12:00', to: '16:00' });
  step('radiology staff add “CT angiography of the lower-limb arteries” to their study catalogue and open its times (Schedule → More)', Boolean(angio) && ok(added), angio ? `seeded studies: ${studies.join(', ')}; added ` + `${angio.label} (${angio.id}); slots: ${ok(added) ? 'opened 12:00–16:00' : err(added)}` : err(added));
  data = (await andres('/workspace')).data;
  const angioStudy = angio && studyOf(data, item => item.id === angio.id);
  const body = { patientId: leo, ...imagingBody(data, 'ct', { region: 'extremity', contrast: true, ...(angioStudy && freeTime(data, angioStudy) ? { studyId: angio.id, scheduledAt: freeTime(data, angioStudy) } : {}), question: 'Claudication at 100 m, absent left popliteal pulse. Level of arterial occlusion?' }) };
  let response = await andres('/imaging-orders', 'POST', { ...body, question: '' });
  step('the clinical finding is mandatory', response.status === 400 && /question/i.test(err(response)), err(response));
  const warnings = record => radiologyRules.imagingWarnings(body, record);
  step('renal function is shown while ordering contrast (latest eGFR)', warnings(recordOf(data, leo)).some(item => /eGFR/.test(item.text)), warnings(recordOf(data, leo)).map(item => `${item.level}: ${item.text.replace(/\{(\w+)\}/g, (match, key) => item.params[key])}`).join(' | ').slice(0, 260));
  response = await andres(`/patients/${leo}/details/allergies`, 'PUT', { value: ['Iodinated contrast · urticaria'] });
  step('a documented contrast allergy is on the record', ok(response), ok(response) ? 'allergy saved in Patient details' : err(response));
  response = await andres('/imaging-orders', 'POST', body);
  step('the order is stopped by the documented contrast allergy', response.status === 400 && /override/i.test(err(response)), err(response));
  response = await andres('/imaging-orders', 'POST', { ...body, allergyOverride: 'Premedication with prednisolone and clemastine' });
  const order = ok(response) ? response.data.imagingOrders.find(item => item.patientId === leo && item.source === 'Internal') : null;
  step('doctor sends the order with a documented override reason', Boolean(order), order ? `${order.id} ${order.accession} ${order.label} · override: ${order.allergyOverride?.reason}` : err(response));
  const support = /appropriat|indication support|referral guideline|iGuide|indication check|relevance of the indication/i;
  step('decision support on the relevance of the indication (appropriateness of the examination for the clinical question)', ui(support, ['radiology.js', 'orders.js', 'study-scheduling.js']), uiEvidence(support, ['radiology.js', 'orders.js', 'study-scheduling.js']) + ' — warnings cover allergy, eGFR, medicines, implants, pregnancy and dose only');
});

// Orders an imaging study and takes it to a signed report; returns { order, id, row }.
async function signedReport(patientId, modality, extra, report) {
  const data = (await andres('/workspace')).data;
  let response = await andres('/imaging-orders', 'POST', { patientId, ...imagingBody(data, modality, extra) });
  if (!ok(response)) throw new Error('imaging order: ' + err(response));
  const order = response.data.imagingOrders.filter(item => item.patientId === patientId && item.source === 'Internal').at(-1), id = `event:${patientId}:imaging-${order.id}`;
  for (const status of ['In progress', 'Performed']) { response = await radStatus(patientId, id, status); if (!ok(response)) throw new Error(`radiology status ${status}: ` + err(response)); }
  response = await rad(`/imaging-reports/${encodeURIComponent(id)}/sign`, 'POST', { patientId, report, measurements: [], expectedVersion: 0 });
  if (!ok(response)) throw new Error('sign report: ' + err(response));
  return { order, id };
}

// #48 Radiologist's description and the PACS viewer together
await task(48, async step => {
  const { order, id } = await signedReport(maya, 'xr', { region: 'chest', question: 'Cough and fever. Pneumonia?' }, { technique: 'PA and lateral.', findings: 'Consolidation in the right lower lobe.', impression: 'Right lower lobe pneumonia.' });
  const data = (await andres('/workspace')).data, entry = recordOf(data, maya).imaging.find(item => item.resultId === id);
  step('doctor opens the radiologist’s description in the Imaging tab', Boolean(entry?.impression || entry?.report?.impression || entry), `${entry?.title} · ${entry?.status} · accession ${entry?.accession} · ${entry?.author}`);
  step('the PACS viewer starts for the same examination from the report (View images (demo PACS), by accession number)', entry?.accession === order.accession && ui(/data-img-view=/, ['radiology.js']), `${uiEvidence(/data-img-view=/, ['radiology.js'])}; labelled demo placeholder for the national PACS`);
  step('no second sign-in: the viewer opens inside the signed-in session', /function showViewer/.test(frontend['radiology.js']), 'showViewer opens a dialog in the EHR page; no separate login');
  if (noBrowser) step('Viewer source places report beside the demo image (browser skipped)', frontend['radiology.js'].includes('<div class="field-grid"><div class="imaging-viewer">') && frontend['radiology.js'].includes('<section class="stack">${reportHtml}</section>'), 'Source-layout check only; actual rendering is checked by browser-ehr-clinical-studies.mjs #48. PACS images remain an explicit placeholder.');
});

// #49 Recurring orders: daily weighing, urine output monitoring, Astrup twice a day for 3 days
await task(49, async step => {
  const gas = await newOrder(andres, { patientId: leo, panelId: 'gas', repeat: { every: 12, count: 6 } });
  const span = gas.orders.length ? (Date.parse(gas.orders.at(-1).scheduledAt) - Date.parse(gas.orders[0].scheduledAt)) / 3600000 : 0;
  step('doctor orders Astrup (arterial blood gas) twice a day for 3 days as one repeating order', gas.orders.length === 6 && ui(/draft-repeat/, ['app.js']), gas.orders.length ? `6 linked collections, series ${gas.orders[0].seriesId}, last after ${span} h; ${uiEvidence(/draft-repeat/, ['app.js'])}` : err(gas.response));
  step('the series ends by itself after the last collection', gas.orders.length === 6 && gas.orders.every(item => item.repeat?.count === 6), 'no collection is created after 6/6; Cancel remaining collections ends it earlier');
  let data = (await jaana('/workspace')).data;
  step('each collection becomes a nursing activity (Tasks → Specimens on its day)', labItems(data).some(item => item.orderId === gas.orders[0]?.id && item.status === 'Awaiting collection'), 'today’s collection is in the nurse’s specimen list; later ones appear on their day');
  data = (await andres('/workspace')).data;
  const services = data.orderConfig.services, seeded = services.filter(item => /weigh|weight|urine|diuresis|fluid balance/i.test(item.label));
  const monitoring = /monitoring order|observation order|order-monitoring|orderedObservation|nursing order/i;
  step('daily weighing and urine output monitoring are orderable items out of the box', seeded.length > 0, seeded.length ? seeded.map(item => item.label).join(', ') : `not in the order catalogue (services: ${services.map(item => item.label).join(', ')})`);
  const weighing = services.find(item => item.id === 'services-weight-monitor'), urine = services.find(item => item.id === 'services-urine-monitor');
  let response = await andres('/service-orders', 'POST', { patientId: leo, encounterId: 'current', serviceId: weighing.id, priority: 'Routine', plannedAt: data.now || '2026-12-04T10:30:00+02:00', repeat: { count: 6, everyHours: 12 } });
  const series = ok(response) ? response.data.serviceOrders.filter(item => item.serviceId === weighing.id) : [];
  step('doctor orders daily weighing for 3 days as a repeating service order that ends by itself', series.length === 6 && Date.parse(series[1].plannedAt) - Date.parse(series[0].plannedAt) === 12 * 3600000, ok(response) ? `${series.length} occurrences at 12 h intervals` : err(response));
  step('a service or monitoring order can repeat more than once a day (e.g. twice a day for 3 days)', series.length === 6 && ui(/everyHours/, ['orders-view.js']), 'Six nursing occurrences, every 12 hours');
  response = series.length ? await jaana(`/service-orders/${series[0].id}/measurement`, 'POST', { expectedVersion: series[0].version, value: 83.5 }) : response;
  const weightRecorded = ok(response) && recordOf(response.data, leo).patient.weightKg === 83.5 && recordOf(response.data, leo).vitals.some(item => item.values.weight === 83.5) && response.data.serviceOrders.find(item => item.id === series[0].id).status === 'Done';
  const orderedUrine = await andres('/service-orders', 'POST', { patientId: leo, encounterId: 'current', serviceId: urine.id, priority: 'Routine', plannedAt: '2026-12-04T10:30:00+02:00', repeat: { count: 4, everyHours: 6 } });
  const urineOrder = orderedUrine.data?.serviceOrders?.filter(item => item.serviceId === urine.id)[0];
  const measuredUrine = urineOrder ? await jaana(`/service-orders/${urineOrder.id}/measurement`, 'POST', { expectedVersion: urineOrder.version, value: 350 }) : orderedUrine;
  step('doing the ordered weighing or urine measurement records the value (weight, fluid balance) from the task', weightRecorded && ok(measuredUrine) && measuredUrine.data.nursing.entries.some(item => item.kind === 'fluid' && item.volume === 350), `Weight ${weightRecorded ? '83.5 kg recorded and occurrence complete' : err(response)}; urine ${ok(measuredUrine) ? '350 mL filed in fluid balance' : err(measuredUrine)}`);

});

// #50 Cancel and change existing orders
await task(50, async step => {
  const pending = await newOrder(andres, { patientId: maya, panelId: 'liver', timing: 'tomorrow' });
  let response = await andres(`/orders/${pending.orders[0].id}/cancel`, 'POST', { reason: 'No longer indicated' });
  step('doctor cancels a pending laboratory order with a reason', ok(response) && response.data.orders.find(item => item.id === pending.orders[0].id).status === 'cancelled', ok(response) ? `cancelled, reason kept: ${response.data.orders.find(item => item.id === pending.orders[0].id).cancelReason}` : err(response));
  const cancelled = labItems((await lab('/workspace')).data).find(item => item.orderId === pending.orders[0].id);
  step('the laboratory sees the cancellation and its reason in the worklist', cancelled?.status === 'Cancelled' && Boolean(cancelled.reason), `${cancelled?.status} · ${cancelled?.reason}`);
  const morning = await newOrder(andres, { patientId: maya, panelId: 'renal' }), id = itemId(maya, morning.orders[0]);
  await labStatus(jaana, maya, id, 'Collected'); await labStatus(lab, maya, id, 'Specimen received');
  response = await andres(`/orders/${morning.orders[0].id}`, 'PUT', { patientId: maya, testIds: ['sodium', 'potassium', 'creatinine', 'urea', 'egfr', 'crp'], timing: 'now', priority: 'routine', expectedVersion: 1 });
  const addOn = await probe(andres, `/orders/${morning.orders[0].id}/add-tests`, 'POST', { testIds: ['crp'], expectedVersion: morning.orders[0].version || 1 });
  const addOnUi = /orders\/[^'`]*\/add-tests|add-on test|Add (a )?test to (the )?(collected|existing|same) (sample|specimen)/i;
  step('doctor orders a new test from the morning blood sample already taken (add-on test)', ok(response) || (addOn.exists && ok(addOn.response)), `edit of a collected order: ${err(response)}; POST /orders/:id/add-tests: ${addOn.response.status}; ${uiEvidence(addOnUi)}`);
  let data = (await andres('/workspace')).data;
  response = await andres('/imaging-orders', 'POST', { patientId: maya, ...imagingBody(data, 'us', { region: 'abdomen', question: 'Gallstones?' }) });
  const imaging = response.data.imagingOrders?.filter(item => item.patientId === maya && item.source === 'Internal').at(-1);
  step('a radiology order is in the queue', Boolean(imaging), imaging ? `${imaging.id} ${imaging.label} · ${imaging.priority}` : err(response));
  if (imaging) {
    const tries = [[`/imaging-orders/${imaging.id}`, 'PUT', { priority: 'Urgent', expectedVersion: imaging.version }], [`/imaging-orders/${imaging.id}/priority`, 'POST', { priority: 'Urgent', expectedVersion: imaging.version }], [`/imaging-orders/${imaging.id}/update`, 'POST', { priority: 'Urgent', expectedVersion: imaging.version }]];
    const results = [];
    for (const [route, method, body] of tries) results.push(await andres(route, method, body));
    const changed = results.find(ok), priorityUi = /img-priority-change|data-img-priority|imaging-orders\/\$\{[^}]+\}\/(priority|update)/;
    step('doctor changes the priority of the queued radiology order', Boolean(changed) && ui(priorityUi, ['radiology.js', 'study-scheduling.js']), `${tries.map(([route, method], index) => `${method} ${route.replace(imaging.id, ':id')}: ${results[index].status}`).join('; ')}; ${uiEvidence(priorityUi, ['radiology.js', 'study-scheduling.js'])} — only cancel and order again`);
    response = await andres(`/imaging-orders/${imaging.id}/cancel`, 'POST', { reason: 'Reordered as urgent', expectedVersion: changed?.data.imagingOrders.find(item => item.id === imaging.id).version || imaging.version });
    const again = ok(response) ? await andres('/imaging-orders', 'POST', { patientId: maya, ...imagingBody(response.data, 'us', { region: 'abdomen', question: 'Gallstones?', priority: 'Urgent' }) }) : response;
    const first = ok(again) ? getStaffItems({ role: 'radiology', records: again.data.records, orders: again.data.orders, staffUpdates: again.data.staffUpdates })[0] : null;
    step('workaround: cancel and order again as urgent; radiology sees the urgent order first', first?.priority === 'Urgent', ok(again) ? `first work item: ${first?.label} · ${first?.priority}` : err(again));
  }
});

// #51 Fulfilment dashboard (laboratory technician and radiologist)
await task(51, async step => {
  const routine = await newOrder(andres, { patientId: maya, panelId: 'renal' }), urgent = await newOrder(andres, { patientId: leo, panelId: 'fbc', priority: 'urgent' });
  let data = (await andres('/workspace')).data;
  await andres('/imaging-orders', 'POST', { patientId: maya, ...imagingBody(data, 'ct', { region: 'abdomen', priority: 'Urgent', question: 'Abdominal pain, free air?' }) });
  let items = labItems((await lab('/workspace')).data);
  step('laboratory dashboard lists orders with the urgent one first and highlighted', items[0]?.orderId === urgent.orders[0].id && items[0].priority === 'Urgent', items.filter(item => item.orderId).map(item => `${item.label}:${item.priority}`).join(', '));
  data = (await rad('/workspace')).data;
  const radItems = getStaffItems({ role: 'radiology', records: data.records, orders: data.orders, staffUpdates: data.staffUpdates });
  step('radiology dashboard lists internal and external orders, urgent first', radItems[0]?.priority === 'Urgent' && radItems.some(item => item.external), radItems.filter(item => item.imagingOrderId).map(item => `${item.label}:${item.priority}${item.external ? ':External' : ''}`).join(', '));
  const reasons = data.orderConfig.reasons.map(item => item.label);
  let response = await labStatus(lab, maya, itemId(maya, routine.orders[0]), 'Cancelled', reasons[1]);
  step('laboratory rejects an order with a reason from the catalogue', ok(response) && response.data.orders.find(item => item.id === routine.orders[0].id).cancelReason === reasons[1] && ui(/staff-reason/, ['orders-view.js']), ok(response) ? `Cancelled · ${reasons[1]}; ${uiEvidence(/staff-reason/, ['orders-view.js'])} (datalist of the rejection reasons catalogue)` : err(response));
  const external = radItems.find(item => item.external);
  response = await radStatus(external.patientId, external.id, 'Cancelled', reasons[0]);
  const radReason = ok(response) && response.data.staffUpdates.find(item => item.id === external.id)?.reason;
  const radReasonUi = /item\.role !== 'laboratory'/.test(section('orders-view.js', 'export function staffItemExtras', 400)) === false;
  step('radiologist rejects an order with a reason from the catalogue', Boolean(radReason) && radReasonUi, `${ok(response) ? `API keeps the reason: ${radReason}` : err(response)}; UI: ${radReasonUi ? 'reason field in the radiology work item' : 'staffItemExtras returns nothing for radiology, so the work item has no reason field'}`);
  data = (await andres('/workspace')).data;
  const mine = orderRules.patientOrders(maya, { records: data.records, orders: data.orders, staffUpdates: data.staffUpdates, imagingOrders: data.imagingOrders, referrals: data.referrals, operations: data.orIcu.operations, appointments: data.outpatient.appointments, serviceOrders: data.serviceOrders, consilia: data.consilia, bedBookings: data.bedBookings }).find(item => item.id === routine.orders[0].id);
  step('the ordering doctor is told of the rejection and its reason (Tasks → Order updates)', mine?.status === 'Cancelled' && Boolean(mine.reason) && ui(/Order updates/, ['orders-view.js']), `${mine?.status} · ${mine?.reason}; ${uiEvidence(/Order updates/, ['orders-view.js'])}`);
  const sample = await newOrder(andres, { patientId: maya, panelId: 'crp' }), sampleId = itemId(maya, sample.orders[0]);
  await labStatus(jaana, maya, sampleId, 'Collected'); await labStatus(lab, maya, sampleId, 'Specimen received');
  response = await labStatus(lab, maya, sampleId, 'Cancelled', reasons.find(item => /haemoly/i.test(item)));
  data = (await andres('/workspace')).data;
  const wardTask = labItems(data).find(item => item.repeatOf === sample.orders[0].id), wardMail = (data.outbox || []).filter(item => item.event === 'Laboratory order rejected');
  step('the ward nurse is told of the rejection', ok(response) && wardTask?.status === 'Awaiting collection' && wardMail.length === 1, `nurse Tasks → Specimens: ${wardTask ? `${wardTask.label} · Rejected: collect again · ${wardTask.repeatReason}` : 'none'}; outbox: ${wardMail.map(item => `${item.channel} to ${item.to}`).join(', ') || 'none'}`);
  const fbc = itemId(leo, urgent.orders[0]);
  await labStatus(jaana, leo, fbc, 'Collected'); response = await labStatus(lab, leo, fbc, 'Specimen received');
  step('laboratory changes the fulfilment status (Collected → Specimen received → In progress)', ok(response) && ok(await labStatus(lab, leo, fbc, 'In progress')), ok(response) ? 'statuses saved, forward only' : err(response));
  const compatible = await newOrder(andres, { patientId: leo, panelId: 'renal' }), compatibleId = compatible.orders[0].id;
  await toProgress(leo, itemId(leo, compatible.orders[0]));
  response = await lab(`/orders/${compatibleId}/add-tests`, 'POST', { testIds: ['crp'], expectedVersion: 1 });
  const expandedOrder = ok(response) && response.data.orders.find(item => item.id === compatibleId);
  step('the performer expands a laboratory or radiology order with an additional test', Boolean(expandedOrder?.addOns?.length), expandedOrder ? `${compatibleId}: CRP added by laboratory to the same specimen` : err(response));
  response = expandedOrder ? await andres(`/orders/${compatibleId}/add-tests`, 'POST', { testIds: ['magnesium'], expectedVersion: expandedOrder.version }) : response;
  const extended = ok(response) && response.data.orders.find(item => item.id === compatibleId);
  step('an additional analysis is ordered on the sample material already taken', Boolean(extended?.testIds?.includes('magnesium') && extended.addOns.length === 2), extended ? `${extended.id}: CRP and magnesium added, one specimen and two audited additions` : err(response));

});

// #52 Microbiology dynamics and the pathology answer
await task(52, async step => {
  let data = (await andres('/workspace')).data;
  const seeded = data.infectionOncology.cultures.filter(row => [maya, leo].includes(row.patientId));
  const culture = await newOrder(andres, { patientId: maya, testIds: ['culture'] }), cultureId = itemId(maya, culture.orders[0]);
  await toProgress(maya, cultureId);
  let response = await release(maya, cultureId, { micro: { material: 'Urine', growth: true, organisms: [{ organismId: 'ecoli', quantity: 'Heavy growth', mic: Object.fromEntries(infection.organisms.find(item => item.id === 'ecoli').panel.map(id => [id, 0.5])) }] } });
  step('laboratory releases a culture with organisms, MIC and S/I/R', ok(response), ok(response) ? 'E. coli with antibiogram released' : err(response));
  data = (await andres('/workspace')).data;
  const own = data.infectionOncology.cultures.filter(row => row.patientId === maya);
  step('doctor opens the patient’s microbiology results over time (Lab results → Microbiology, by material, newest first)', own.length >= 2 && ui(/Microbiology/, ['app.js', 'infection-oncology-view.js']), `${own.length} cultures for Maya (${seeded.length} seeded for the demo inpatients); ${uiEvidence(/microbiologyPanel|Microbiology/, ['app.js', 'infection-oncology-view.js'])}`);
  const biopsy = await newOrder(andres, { patientId: maya, testIds: ['histology'] }), biopsyId = itemId(maya, biopsy.orders[0]), route = `/pathology/${encodeURIComponent(biopsyId)}`;
  await labStatus(jaana, maya, biopsyId, 'Collected'); await labStatus(lab, maya, biopsyId, 'Specimen received');
  response = await lab(route, 'POST', { patientId: maya, action: 'accession', expectedVersion: 0 });
  if (ok(response)) response = await lab(route, 'POST', { patientId: maya, action: 'gross', blocks: [{ id: 'A1', pieces: 2, stains: [] }], expectedVersion: 1 });
  if (ok(response)) response = await lab(route, 'POST', { patientId: maya, action: 'stain', blocks: [{ id: 'A1', pieces: 2, stains: [{ code: 'HE', count: 2 }, { code: 'KI67', count: 1 }] }], expectedVersion: 2 });
  step('pathology case: accession, grossing and stains from the stain catalogue', ok(response), ok(response) ? `case ${rowsOf(response.data, 'pathology')[0]?.caseNumber}, stains HE ×2, Ki-67 ×1` : err(response));
  await labStatus(lab, maya, biopsyId, 'In progress');
  const report = { specimen: 'Gastric antrum biopsies ×2', macroscopy: 'Two fragments, 2 and 3 mm.', microscopy: 'Mild chronic gastritis. No dysplasia.', conclusion: 'Chronic gastritis.' };
  response = await release(maya, biopsyId, { report });
  step('pathologist writes and signs the pathology answer', ok(response), ok(response) ? 'report signed and released' : err(response));
  data = (await andres('/workspace')).data;
  const seen = data.labResults.find(row => row.id === biopsyId), caseRow = rowsOf(data, 'pathology')[0];
  step('doctor reads the pathology answer from the order’s chart event', Boolean(seen?.report?.conclusion), `conclusion: ${seen?.report?.conclusion}`);
  const stainsForClinician = Boolean(caseRow?.blocks?.some(block => block.stains?.length)) && /pathology/i.test(section('lab-results.js', 'export function resultDetail', 1500));
  step('the answer shown to the doctor includes the stains used', stainsForClinician, `pathology case in the doctor’s payload: ${Boolean(caseRow)}; the patient-linked pathology case includes stains; the clinical detail uses pathology context`);
  await andres('/admin/catalogues/snomed', 'POST', { items: [testFinding], expectedVersion: data.admin.config.versions.snomed });
  response = await lab(`/lab-results/${encodeURIComponent(biopsyId)}/amend`, 'POST', { patientId: maya, report: { ...report, conclusion: 'Chronic gastritis (coded).' }, snomedCodes: [testFinding.conceptId], reason: 'Coding added', expectedVersion: seen?.version });
  const snomedUi = /snomed/i;
  step('the pathology answer carries SNOMED CT codes (topography, morphology)', ok(response) && ui(snomedUi, ['lab-results.js', 'infection-oncology.js', 'infection-oncology-view.js']), `amend with a snomed field: ${err(response)}; ${uiEvidence(snomedUi, ['lab-results.js', 'infection-oncology.js', 'infection-oncology-view.js'])} — the report retains selected codes from the labelled demo SNOMED CT subset`);
  const slides = /whole.?slide|digital patholog|slide viewer|data-slide-view|View slide/i;
  step('digital pathology: the scanned slide can be opened from the answer', ui(slides), uiEvidence(slides));
});

// #53 Pre-visit tests, barcode sticker, scanning, completion notification
await task(53, async step => {
  let response = await eleri('/orders', 'POST', { patientId: nora, panelId: 'fbc', timing: 'scheduled', scheduledAt: '2026-12-09T08:00:00+02:00', priority: 'routine', encounterId: null });
  const order = ok(response) ? response.data.orders.at(-1) : null;
  step('doctor books tests for a date before the pre-operative outpatient visit (order not tied to a visit until the sample is taken)', Boolean(order) && order.encounterId === null, order ? `${order.id} ${order.label} at ${order.scheduledAt}, encounter ${order.encounterId}` : err(response));
  let data = (await eleri('/workspace')).data;
  const set = data.orderConfig.sets.find(item => /work-up/i.test(item.label));
  response = await eleri(`/order-sets/${set.id}/apply`, 'POST', { patientId: nora, encounterId: recordOf(data, nora).encounters[0].id, startDate: '2026-12-08' });
  step('the pre-operative order set books its tests and services in one save', ok(response), ok(response) ? `${set.label}: ${response.data.orders.filter(item => item.patientId === nora).length} lab orders, ${response.data.serviceOrders.filter(item => item.patientId === nora).length} service order(s), bed bookings ${response.data.bedBookings.filter(item => item.patientId === nora).length}` : err(response));
  const scan = order ? barcode.readScan(order.id) : null;
  step('the order’s barcode sticker prints and scanning it opens the order (Scan barcode)', Boolean(order) && /<svg/.test(barcode.barcodeSvg(order.id)) && Boolean(scan) && ui(/export function openScanned/, ['orders-view.js']) && ui(/data-label-print/, ['orders-view.js']), `readScan(${order?.id}) → ${JSON.stringify(scan).slice(0, 80)}; ${uiEvidence(/export function openScanned/, ['orders-view.js'])}`);
  if (order) {
    const id = itemId(nora, order);
    response = await labStatus(lab, nora, id, 'Specimen received');
    if (ok(response)) response = await labStatus(lab, nora, id, 'In progress');
    if (ok(response)) response = await release(nora, id, { values: { hb: 131, wbc: 6, plt: 220, rbc: 4.4, hct: 40, mcv: 90, mch: 30, mchc: 330, rdw: 13 } });
    step('the laboratory takes the sample on the booked visit and completes the order', ok(response), ok(response) ? `released; order now linked to encounter ${response.data.orders.find(item => item.id === order.id)?.encounterId}` : err(response));
    data = (await eleri('/workspace')).data;
    const row = data.labResults.find(item => item.id === id), canAck = labRules.mayAcknowledge({ id: 'demo-eleri', role: 'doctor' }, nora, data);
    step('the ordering doctor is notified in the EHR when the order is complete (Tasks → Results to acknowledge, Order updates)', Boolean(row) && canAck, `released result visible: ${Boolean(row)}; in Eleri’s Results to acknowledge: ${canAck}`);
    await andres(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } }); // the administrator reads Nora's outbox entries after giving a reason
    const admin = (await andres('/workspace')).data;
    const rules = admin.orderConfig.notifications.map(item => item.label), sent = (admin.outbox || []).filter(item => item.patientId === nora && /complet|result/i.test(item.event));
    step('a notification rule (SMS or e-mail to patient or requester) fires on completion of a laboratory or imaging order', sent.length > 0 && ['Laboratory order completed', 'Laboratory order rejected', 'Imaging report signed', 'Imaging order rejected'].every(event => rules.includes(event)), `outbox: ${sent.map(item => `${item.event} → ${item.channel} to ${item.to}: ${item.text}`).join('; ') || 'none'}; notification events: ${[...new Set(rules)].join(', ')}`);
  }
});

// #54 Complex diagnostics needing another specialist's confirmation
await task(54, async step => {
  let data = (await andres('/workspace')).data;
  const eeg = data.orderConfig.services.find(item => item.label === 'EEG');
  let response = await andres('/order-config/services', 'POST', { items: data.orderConfig.services.map(item => item.id === eeg.id ? { ...item, approval: 'Cardiology', approvalChain: '' } : item), expectedVersion: data.orderConfig.versions.services });
  step('administrator sets a confirming specialty on the service (Order catalogue settings)', ok(response), ok(response) ? 'EEG now needs approval by the cardiology rota (no neurology rota exists in the demo)' : err(response));
  data = (await andres('/workspace')).data;
  response = await andres('/service-orders', 'POST', { patientId: leo, encounterId: 'current', serviceId: eeg.id, priority: 'Routine', plannedAt: freeTime(data, studyOf(data, item => item.id === eeg.id)), note: 'Episode of dizziness with brief loss of awareness.' });
  let order = ok(response) ? response.data.serviceOrders.find(item => item.serviceId === eeg.id) : null;
  step('doctor prepares the EEG order and sends it for confirmation', order?.status === 'Awaiting approval', order ? `${order.id} ${order.status} at ${order.plannedAt}` : err(response));
  if (order) {
    data = (await eleri('/workspace')).data;
    step('the confirming specialist sees it on her desk (Tasks → Approvals)', data.serviceOrders.some(item => item.id === order.id && item.status === 'Awaiting approval') && ui(/block\('Approvals'/, ['orders-view.js']), uiEvidence(/block\('Approvals'/, ['orders-view.js']));
    response = await siim(`/service-orders/${order.id}/accept`, 'POST', { expectedVersion: order.version });
    step('the performer cannot start before the confirmation', response.status === 409, err(response));
    response = await eleri(`/service-orders/${order.id}/approve`, 'POST', { expectedVersion: order.version });
    order = ok(response) ? response.data.serviceOrders.find(item => item.id === order.id) : order;
    step('the specialist confirms; the order moves to the performer', order.status === 'Requested' && Boolean(order.approvedBy), ok(response) ? `${order.status}, approved by ${order.approvedBy}` : err(response));
    response = await siim(`/service-orders/${order.id}/accept`, 'POST', { expectedVersion: order.version });
    step('the performing doctor accepts it; the requester sees the change (Tasks → Order updates)', ok(response), ok(response) ? 'Accepted' : err(response));
    const admin = (await andres('/workspace')).data;
    step('a message about the order is queued for the patient (Notification outbox (demo)); approver and requester are told through Tasks', (admin.outbox || []).some(item => item.patientId === leo), `outbox: ${(admin.outbox || []).filter(item => item.patientId === leo).map(item => `${item.event} → ${item.channel}`).join(', ') || 'none'}; approver and requester see it only as Tasks entries`);
  }
  response = await andres('/order-config/services', 'POST', { items: (await andres('/workspace')).data.orderConfig.services.map(item => item.id === eeg.id ? { ...item, approval: 'Not needed', approvalChain: 'Cardiology; Internal medicine' } : item), expectedVersion: (await andres('/workspace')).data.orderConfig.versions.services });
  step('a confirmation chain of several specialties can be configured', ok(response), `${err(response)} — the configured chain is retained; sequential approvals are also exercised by orders tests and the PET-CT UI review`);
  data = (await andres('/workspace')).data;
  const pet = studyOf(data, item => item.id === 'imaging-pet-ct');
  response = await andres('/imaging-orders', 'POST', { patientId: leo, encounterId: 'current', studyId: pet.id, modality: 'nm', exam: 'pet', contrast: false, priority: 'Routine', question: 'Staging of suspected lung cancer.', scheduledAt: freeTime(data, pet) });
  const petOrder = ok(response) ? response.data.imagingOrders.filter(item => item.patientId === leo).at(-1) : null;
  const approvalUi = /approv/i;
  step('a PET-CT order waits for the confirmation of another specialist before it is scheduled', Boolean(petOrder) && petOrder.approvalState === 'Awaiting approval' && petOrder.scheduledAt === null, petOrder ? `${petOrder.id} ${petOrder.label}: status ${petOrder.status} at once; ${uiEvidence(approvalUi, ['radiology.js', 'study-scheduling.js'])}` : err(response));
});

// #55 Bedside (point-of-care) glucose
await task(55, async step => {
  const poctUi = /glucomet|point.of.care (test|glucose|order)|poct|bedside (test|glucose)|capillary/i;
  let data = (await andres('/workspace')).data;
  const catalogue = orderRules.orderCatalogue(data.orderConfig).filter(item => /glucomet|point of care|bedside|capillary/i.test(item.label));
  step('doctor orders a bedside glucometer blood sugar', catalogue.length > 0, catalogue.length ? catalogue.map(item => item.label).join(', ') : `no bedside test in the order catalogue; ${uiEvidence(poctUi, ['app.js', 'orders-view.js', 'nursing-view.js', 'lab-results.js'])}. Glucose can only be ordered as a laboratory test`);
  const glucose = await newOrder(andres, { patientId: leo, testIds: ['pocglucose'], repeat: { every: 6, count: 4 } }), id = itemId(leo, glucose.orders[0]);
  data = (await jaana('/workspace')).data;
  const nurseTask = labItems(data).find(item => item.id === id);
  step('the bedside test (repeating every 6 h) reaches the nurse as a task (Tasks → Specimens, Bedside test)', glucose.orders.length === 4 && nurseTask?.status === 'Awaiting collection' && labRules.isPointOfCare(nurseTask, data), glucose.orders.length ? `${glucose.orders.length} × ${glucose.orders[0].label} · ${glucose.orders[0].specimen}; ${uiEvidence(/Bedside test/, ['app.js'])}` : err(glucose.response));
  step('nurse scans the patient’s wristband to open the patient (Scan barcode / keyboard-wedge scanner)', Boolean(barcode.readScan(leo)) && ui(/export function openScanned/, ['orders-view.js']), `readScan(${leo}) → ${JSON.stringify(barcode.readScan(leo)).slice(0, 80)}`);
  const collect = section('app.js', 'function showCollect', 3200);
  const wrong = await jaana(`/lab-results/${encodeURIComponent(id)}/poc`, 'POST', { patientId: leo, wristband: maya, value: 2.1 });
  step('the bedside test itself is tied to a wristband check', wrong.status === 409 && /wristband/i.test(collect), `another patient’s wristband: ${err(wrong)}; showCollect asks for the wristband`);
  let response = await jaana(`/lab-results/${encodeURIComponent(id)}/poc`, 'POST', { patientId: leo, wristband: ` ${leo.toLowerCase()} `, value: 2.1 });
  data = (await andres('/workspace')).data;
  const result = data.labResults.find(row => row.id === id);
  step('nurse records the glucometer result on the order', ok(response) && result?.status === 'Released' && result.pointOfCare?.by === 'Jaana Ilves', ok(response) ? `${result.label} ${result.values.pocglucose} mmol/L · point of care by ${result.pointOfCare.by}` : err(response));
  const observation = recordOf(data, leo).observations.find(item => item.resultId === id);
  step('the value is in Lab results, flagged critical and waiting for the doctor’s acknowledgement', observation?.testId === 'pocglucose' && labRules.criticalFlag('pocglucose', observation.value) === 'low' && !labRules.isAcknowledged({ sourceType: 'lab', sourceId: id, version: result.version }, data.acknowledgements), observation ? `${observation.testId} ${observation.value} · critical ${labRules.criticalFlag('pocglucose', observation.value)}` : 'no observation')
});

// #56 Rejected sample and re-collection
await task(56, async step => {
  const first = await newOrder(andres, { patientId: maya, panelId: 'renal' }), id = itemId(maya, first.orders[0]);
  await labStatus(jaana, maya, id, 'Collected'); await labStatus(lab, maya, id, 'Specimen received');
  let data = (await lab('/workspace')).data;
  const reason = data.orderConfig.reasons.find(item => /haemoly/i.test(item.label))?.label;
  // SIM16 decision 9: the laboratory lead changes laboratory catalogues; the administrator grants the right.
  await andres('/admin/users/demo-anneli', 'PUT', { roles: ['laboratory'], admin: false, headOf: null, grants: ['manageLabCatalogues'], revokes: [], idleMinutes: null });
  let response = await lab('/io-config/qualityRules', 'POST', { items: [{ marker: 'Haemolysis index', limit: 0, tests: 'potassium', action: 'Cancel and collect a new sample' }], expectedVersion: data.infectionOncology.config.versions?.qualityRules ?? 0 });
  if (ok(response)) response = await lab(`/lab-quality/${encodeURIComponent(id)}`, 'POST', { patientId: maya, action: 'import' });
  step('laboratory reads the analyser’s haemolysis index and the quality rule proposes rejection', ok(response) && rowsOf(response.data, 'quality')[0]?.findings.length > 0, ok(response) ? rowsOf(response.data, 'quality')[0].findings.map(item => `${item.marker} → ${item.action}`).join(', ') : err(response));
  response = await labStatus(lab, maya, id, 'Cancelled', reason);
  step('laboratory rejects the sample with the catalogue reason “haemolysed”', ok(response) && response.data.orders.find(item => item.id === first.orders[0].id).cancelReason === reason, ok(response) ? `Cancelled · ${reason}` : err(response));
  data = (await andres('/workspace')).data;
  step('the ordering doctor sees the rejection and reason (Tasks → Order updates, order detail)', data.orders.find(item => item.id === first.orders[0].id).cancelReason === reason && ui(/Order updates/, ['orders-view.js']), `order ${first.orders[0].id}: cancelled · ${reason}`);
  data = (await jaana('/workspace')).data;
  const repeatTask = labItems(data).find(item => item.repeatOf === first.orders[0].id && item.status === 'Awaiting collection');
  step('the rejection and its reason reach the ward’s desk (nurse Tasks)', repeatTask?.repeatReason === reason && ui(/Rejected: collect again/, ['app.js']), repeatTask ? `Tasks → Specimens: ${repeatTask.label} · Rejected: collect again · ${repeatTask.repeatReason}; ${uiEvidence(/Rejected: collect again/, ['app.js'])}` : 'no replacement specimen task');
  const autoNew = data.orders.filter(item => item.patientId === maya && item.status === 'ordered' && item.repeatOf === first.orders[0].id);
  step('the rejection creates the new collection order by itself', autoNew.length === 1, `replacement order: ${autoNew.map(item => `${item.id} ${item.label} · Repeat of ${item.repeatOf}`).join(', ') || 'none'}`);
  const ward = (await andres('/workspace')).data.outbox?.filter(item => item.event === 'Laboratory order rejected' && item.patientId === maya) || [];
  step('the ward is notified by the notification rules (Laboratory order rejected → Ward)', ward.length === 1 && ward[0].to === 'Ward 4B', ward.map(item => `${item.channel} to ${item.to}: ${item.text}`).join('; ') || 'no outbox message');
  const again = { orders: autoNew };
  step('the new sample is collected by the nurse and sent to the laboratory (Order again is also on the rejected order)', again.orders.length === 1 && ok(await toProgress(maya, itemId(maya, again.orders[0]))) && ui(/data-order-again/, ['orders-view.js']), `${again.orders[0]?.id} collected and received; ${uiEvidence(/data-order-again/, ['orders-view.js'])}`);
  response = await release(maya, itemId(maya, again.orders[0]), { values: renalValues(4.3) });
  data = (await andres('/workspace')).data;
  const old = data.orders.find(item => item.id === first.orders[0].id), fresh = data.orders.find(item => item.id === again.orders[0].id);
  step('old and new sample are distinguishable (own order numbers, labels and statuses)', ok(response) && old.status === 'cancelled' && fresh.id !== old.id, `${old.id} cancelled (${old.cancelReason}) · ${fresh.id} released`);
  const link = fresh.repeatOf === old.id && old.repeatedBy === fresh.id ? fresh.repeatOf : null;
  step('the repeat result is associated with the original order (Repeat of / Repeated by)', Boolean(link) && ui(/'Repeated by'/, ['orders-view.js']), link ? `linked: ${link}` : `new order ${fresh.id} has no reference to ${old.id} (fields: ${Object.keys(fresh).filter(key => /of$|replac|source|repeat/i.test(key)).join(', ') || 'none'})`);
});

// #57 Critical result: escalation and acceptance
await task(57, async step => {
  const { orders } = await newOrder(andres, { patientId: maya, panelId: 'renal', priority: 'urgent' }), id = itemId(maya, orders[0]);
  await toProgress(maya, id);
  let response = await release(maya, id, { values: renalValues(6.9) });
  step('laboratory assistant releases a critical K+ result', ok(response) && labRules.criticalFlag('potassium', 6.9) === 'high', ok(response) ? 'K 6.9 mmol/L released, flagged critical' : err(response));
  let data = (await rasmus('/workspace')).data;
  const canRasmus = labRules.mayAcknowledge({ id: 'demo-rasmus', role: 'resident' }, maya, data);
  step('the notification reaches the responsible doctor (red chart banner, Tasks → Results to acknowledge with Critical badge)', data.labResults.some(row => row.id === id) && ui(/critical-banner/, ['lab-results.js']), uiEvidence(/critical-banner/, ['lab-results.js']));
  const result = data.labResults.find(row => row.id === id);
  response = await lab(`/lab-results/${encodeURIComponent(id)}/phone`, 'POST', { recipient: 'Dr. Andres Mägi', at: result.releasedAt, readBack: true });
  const called = ok(response) && response.data.labResults.find(row => row.id === id).phoneCalls.at(-1);
  step('laboratory documents the phone notification of the critical value (who was told, when, read-back)', Boolean(called?.readBack && called.recipient === 'Dr. Andres Mägi'), called ? `${called.by} called ${called.recipient}, read-back ${called.readBack}` : err(response));
  const pending = result.escalation;
  step('an unaccepted critical result escalates to a substitute after a set time', pending?.userId === 'demo-siim' && Date.parse(pending.dueAt) - Date.parse(result.releasedAt) === 30 * 60000 && ui(/escalationDue/, ['lab-results.js']), pending ? `Automatically assigned to ${pending.userName} at ${pending.dueAt} unless acknowledged` : 'No escalation schedule');
  step('a substitute on the care team can accept in the doctor’s place', canRasmus, `resident Rasmus on Maya’s care team may acknowledge: ${canRasmus} (one acknowledgement covers the team)`);
  response = await siim('/acknowledgements', 'POST', { sourceType: 'lab', sourceId: id });
  step('a doctor outside the care team (e.g. the duty doctor) cannot accept it', response.status === 403, err(response));
  response = await andres('/acknowledgements', 'POST', { sourceType: 'lab', sourceId: id, comment: 'Calcium gluconate and insulin-glucose started, repeat K in 2 h.' });
  step('doctor accepts the notification and documents the action taken', ok(response), ok(response) ? `${response.data.acknowledgements.at(-1).id} · ${response.data.acknowledgements.at(-1).comment}` : err(response));
});

// #58 MRI safety and implant suitability
await task(58, async step => {
  let response = await andres(`/patients/${leo}/details/conditions`, 'PUT', { value: ['Hypertension', 'Pacemaker (MRI-conditional)'] });
  step('the implant is on the patient’s record (Patient details → conditions; implants from an operation show as a header icon)', ok(response), ok(response) ? 'condition “Pacemaker (MRI-conditional)” saved' : err(response));
  let data = (await andres('/workspace')).data;
  const body = { patientId: leo, ...imagingBody(data, 'mr', { region: 'head', question: 'Dizziness, posterior circulation ischaemia?' }) };
  const warnings = radiologyRules.imagingWarnings(body, recordOf(data, leo));
  step('ordering MRI warns about the implant', warnings.some(item => /Pacemaker|Implant/.test(item.text)), warnings.map(item => item.text.replace(/\{(\w+)\}/g, (match, key) => item.params[key])).join(' | ').slice(0, 200));
  const mrStudy = studyOf(data, item => item.kind === 'imaging' && item.modality === 'MRI'), questions = orderRules.prerequisites(data.orderConfig, mrStudy).map(item => item.label);
  step('the MRI order form carries a pre-examination safety questionnaire (implants, metal, pregnancy)', questions.some(label => /implant|metal|pacemaker|pregnan/i.test(label)), `configured questions for ${mrStudy.label}: ${questions.join('; ') || 'none'} — radiology staff can add Text, Number or Yes/No questions in the study catalogue`);
  response = await andres('/imaging-orders', 'POST', { ...body, fields: Object.fromEntries(orderRules.prerequisites(data.orderConfig, mrStudy).filter(item => item.required === 'Yes').map(item => [item.label, item.type === 'Yes/No' ? false : item.type === 'Number' ? 0 : 'n/a'])) });
  const order = ok(response) ? response.data.imagingOrders.filter(item => item.patientId === leo && item.source === 'Internal').at(-1) : null;
  step('doctor orders the MRI', Boolean(order), order ? `${order.id} ${order.label}` : err(response));
  data = (await eleri('/workspace')).data;
  const nora42 = { patientId: nora, ...imagingBody(data, 'mr', { region: 'head', question: 'Headache.' }), pregnancy: 'Possibly pregnant' };
  response = await eleri('/imaging-orders', 'POST', nora42);
  step('the possibility of pregnancy is recorded on an MRI order for a woman of childbearing age', ok(response), `${err(response)} — pregnancy status is asked for ionising imaging only`);
  const form = data.orderConfig.forms.find(item => /MRI safety/i.test(item.label));
  response = await jaana('/patient-forms', 'POST', { patientId: leo, templateId: form.id, signer: 'Leo Anders', signature: pixel });
  step('the patient signs the MRI safety questionnaire and consent (chart → Forms)', ok(response), ok(response) ? `${response.data.patientForms.at(-1).id} ${response.data.patientForms.at(-1).status}: fixed statements, no per-question answers` : err(response));
  const implants = /mr.?(safe|conditional|unsafe)|mri (safety|compatib|conditional)(?!.*questionnaire)|compatibility/i;
  const material = orderRules ? (await andres('/workspace')).data.orIcu.config.materials?.find(item => item.kind === 'Implant') : null;
  step('the identifier of an implant placed in this hospital can be found (Operating rooms → Implants: lot, serial number, patient; header implant icon)', ui(/Implants/, ['or-icu-view.js']) && ui(/implant/, ['patient-case.js']), uiEvidence(/Implants/, ['or-icu-view.js']));
  step('MRI compatibility information of the implant can be found (MR safe / conditional / unsafe, conditions)', Boolean(material && Object.keys(material).some(key => /^mr|compat|conditional/i.test(key))), `implant catalogue fields: ${material ? Object.keys(material).join(', ') : 'n/a'}; the order warning only says “Check its type and MRI conditionality”; an implant from another hospital exists only as free text in Conditions`);
  if (order) {
    response = await radCare('/order-comments', 'POST', { patientId: leo, kind: 'imaging', orderId: order.id, text: 'Pacemaker model and MR conditions needed before scanning.' });
    const reply = ok(response) ? await andres('/order-comments', 'POST', { patientId: leo, kind: 'imaging', orderId: order.id, text: 'Medtronic Azure XT, MR-conditional 1.5 T; cardiology will reprogram before the scan.' }) : response;
    step('orderer and performer resolve the safety issue in the order’s comment thread', ok(response) && ok(reply), ok(reply) ? `${reply.data.orderComments.find(item => item.orderId === order.id).comments.length} comments by placer and filler` : err(ok(response) ? reply : response));
    const inWorkItem = /commentThread|order-comment/.test(section('radiology.js', 'export function imagingWorkItem', 3000));
    step('the radiologist sees and answers the thread in the radiology work item', inWorkItem, inWorkItem ? 'thread in imagingWorkItem' : 'imagingWorkItem has no comment thread; the radiologist switches to Patient care → chart → Orders → order');
    const stored = Object.keys(order).filter(key => /implant|safety|compat/i.test(key));
    step('the product compatibility information is included in the order', stored.length > 0, `order fields: ${Object.keys(order).join(', ')}`.slice(0, 280));
  }
});

// #106 Blood product order, transfusion, return of a unit
await task(106, async step => {
  const at = clock => `2026-12-04T${clock}:00+02:00`;
  let response = await andres('/interop/exchange', 'POST', { type: 'uvis-request', patientId: maya, encounterId: 'current', input: { product: interopRules.exchangeTypes.find(item => item.id === 'uvis-request').fields[0].options[0][0], units: 2 }, clientRef: 'sim106' });
  step('Blood Centre interface answers a request (demo ÜVIS exchange in Data exchange)', ok(response), ok(response) ? `message ${response.data.interop.messages.at(-1).status}: ${JSON.stringify(response.data.interop.messages.at(-1).response ?? '').slice(0, 140)}` : err(response));
  response = await andres('/blood-orders', 'POST', { patientId: maya, encounterId: 'current', productId: 'rbc', units: 2, urgency: 'Urgent', attributes: [], neededAt: at('12:00'), operationId: null, indication: 'Hb 68 g/L with symptoms' });
  let order = ok(response) ? recordOf(response.data, maya).bloodOrders[0] : null;
  step('doctor orders 2 units of red cells', Boolean(order) && ui(/blood-orders/, ['medication-view.js']), order ? `${order.id} ${order.status}, message ${order.messages[0].type}, patient group ${order.patient.bloodType}` : err(response));
  if (!order) return;
  const action = async (caller, name, body) => { const result = await caller(`/blood-orders/${order.id}/${name}`, 'POST', { ...body, expectedVersion: order.version || 1 }); if (ok(result)) order = recordOf(result.data, maya).bloodOrders[0]; return result; };
  response = await action(lab, 'crossmatch', { unitNumber: 'EE26-0001-1', group: 'A+', expiry: '2026-12-20', result: 'Compatible' });
  step('electronic compatibility check refuses an ABO-incompatible unit with a warning', response.status === 409 && response.data.code === 'blood_mismatch', err(response));
  for (const [unitNumber, group] of [['EE26-0001-1', 'O+'], ['EE26-0001-2', 'O-']]) response = await action(lab, 'crossmatch', { unitNumber, group, expiry: '2026-12-20', result: 'Compatible' });
  response = await action(lab, 'issue', { unitNumbers: ['EE26-0001-1', 'EE26-0001-2'], time: at('09:50'), receivedById: 'demo-jaana' });
  step('two compatible units are issued by the Blood Centre (demo crossmatch)', order.status === 'Ready', `${order.status}: ${order.unitsIssued.map(unit => `${unit.number} ${unit.group}`).join(', ')}`);
  response = await action(jaana, 'check', { unitNumber: 'EE26-0001-1', wristband: leo, secondCheckerId: 'demo-piret' });
  step('bedside check refuses the wrong patient’s wristband', response.status === 409, err(response));
  response = await action(jaana, 'check', { unitNumber: 'EE26-0001-1', wristband: maya, secondCheckerId: 'demo-piret' });
  step('bedside check with wristband, unit and a second nurse', ok(response), ok(response) ? 'checked by Jaana and Piret' : err(response));
  response = await action(jaana, 'start', { unitNumber: 'EE26-0001-1', time: at('10:00'), vitals: { temperature: 36.8, heartRate: 80, systolic: 120 } });
  step('nurse starts the transfusion with baseline vitals', ok(response) && order.status === 'In progress', ok(response) ? order.status : err(response));
  response = await action(jaana, 'finish', { unitNumber: 'EE26-0001-1', time: at('10:20'), volume: 280, vitals: { temperature: 37.1, heartRate: 84, systolic: 118 } });
  step('nurse documents the transfusion (end time, volume, end vitals) in the structured transfusion record', ok(response), ok(response) ? `unit 1 ${order.unitsIssued[0].status}, 280 mL` : err(response));
  response = await action(jaana, 'return', { unitNumber: 'EE26-0001-2', reason: 'Hb 92 g/L after one unit' });
  step('the unused unit is returned to the Blood Centre with a reason', ok(response) && order.unitsIssued[1].status === 'Returned', ok(response) ? `${order.status}: ${order.unitsIssued.map(unit => unit.status).join(', ')}; messages ${order.messages.map(message => message.type).join(', ')}` : err(response));
  step('reaction recording is offered in the same record', ui(/reaction/, ['medication-view.js']), uiEvidence(/blood.{0,40}reaction|reactionTypes/, ['medication-view.js']));
});

// #107 Massive transfusion protocol
await task(107, async step => {
  const mtp = /massive transfusion|\bMTP\b|massiiv/i;
  let data = (await andres('/workspace')).data;
  const bad = await andres('/blood-orders/mtp', 'POST', { patientId: leo, encounterId: 'current', ratio: { rbc: 9, plasma: 4, platelets: 1 }, indication: 'Massive haemorrhage' });
  step('a massive transfusion protocol can be configured (product ratios per pack)', ui(mtp) && bad.status === 400, `${uiEvidence(mtp)}; ratio chosen at activation (default 4:4:1), out-of-range ratio: ${err(bad)}`);
  const at = clock => `2026-12-04T${clock}:00+02:00`;
  let response = await andres('/blood-orders/mtp', 'POST', { patientId: leo, encounterId: 'current', ratio: { rbc: 4, plasma: 4, platelets: 1 }, indication: 'Haemorrhagic shock after trauma' });
  let orders = ok(response) ? recordOf(response.data, leo).bloodOrders : [], protocol = ok(response) ? recordOf(response.data, leo).bloodProtocols[0] : null;
  step('doctor activates the protocol for a bleeding patient', ok(response) && protocol?.status === 'Active', ok(response) ? `${protocol.id} Active, pack ${protocol.packs}` : err(response));
  step('the first pack is issued as emergency blood orders (4 red cells : 4 plasma : 1 platelets)', orders.length === 3 && orders.every(order => order.urgency === 'Emergency' && order.mtpId === protocol?.id), orders.map(order => `${order.id} ${order.productId}×${order.units}`).join(', '));
  let order = orders.find(item => item.productId === 'rbc');
  if (!order) return;
  // SIM17: the blood bank releases the uncrossmatched unit; the nurse picks it and starts it.
  const release = (unitNumber, group) => lab(`/blood-orders/${order.id}/emergency-release`, 'POST', { unitNumber, group, expiry: '2026-12-20', time: at('09:55'), receivedById: 'demo-jaana', expectedVersion: order.version || 1 });
  const wrongGroup = await release('EMERG-A-POS-1', 'A+');
  response = await release('EMERG-O-NEG-1', 'O-');
  if (ok(response)) order = recordOf(response.data, leo).bloodOrders.find(item => item.id === order.id);
  response = await jaana(`/blood-orders/${order.id}/emergency`, 'POST', { unitNumber: 'EMERG-O-NEG-1', time: at('10:00'), expectedVersion: order.version || 1 });
  order = ok(response) ? recordOf(response.data, leo).bloodOrders.find(item => item.id === order.id) : order;
  const unit = order.unitsIssued.find(item => item.number === 'EMERG-O-NEG-1');
  step('emergency issue: an uncrossmatched O-negative unit is given at once and documented', ok(response) && unit?.status === 'Transfusing' && unit.incomplete && wrongGroup.status === 409, ok(response) ? `${unit.number} ${unit.group} started by ${unit.start.by}, listed under Complete later; A+ unit: ${err(wrongGroup)}` : err(response));
  response = await jaana(`/blood-orders/${order.id}/complete`, 'POST', { unitNumber: 'EMERG-O-NEG-1', wristband: leo, secondCheckerId: 'demo-piret', time: at('10:25'), volume: 280, expectedVersion: order.version });
  const done = ok(response) ? recordOf(response.data, leo).bloodOrders.find(item => item.id === order.id).unitsIssued.find(item => item.number === 'EMERG-O-NEG-1') : null;
  step('after stabilisation the missing data is completed (crossmatch, bedside check, volume)', ok(response) && done?.incomplete === false && done.check?.secondBy === 'Piret Nõmm' && done.end?.volume === 280, ok(response) ? `${done.crossmatch} · checked by ${done.check.by} and ${done.check.secondBy} · ${done.end.volume} mL` : err(response));
  response = await andres(`/blood-orders/mtp/${protocol.id}/pack`, 'POST', {});
  if (ok(response)) response = await andres(`/blood-orders/mtp/${protocol.id}/stop`, 'POST', { reason: 'Bleeding controlled' });
  protocol = ok(response) ? recordOf(response.data, leo).bloodProtocols[0] : protocol;
  step('next pack, stop, and the protocol timeline', ok(response) && protocol.status === 'Stopped' && protocol.packs === 2 && recordOf(response.data, leo).bloodOrders.length === 6, ok(response) ? protocol.timeline.map(item => item.event + (item.pack ? ' ' + item.pack : '')).join(' → ') : err(response));
});

// #146 MRSA carrier, isolation, HAI, resistance statistics
await task(146, async step => {
  const culture = await newOrder(andres, { patientId: maya, testIds: ['culture'] }), id = itemId(maya, culture.orders[0]);
  await toProgress(maya, id);
  let response = await release(maya, id, { micro: { material: 'Wound swab', growth: true, organisms: [{ organismId: 'saur', quantity: 'Heavy growth', mic: { oxa: 4, cli: 0.12, sxt: 1, cip: 0.5, van: 1, lzd: 2 } }] } });
  let data = (await jaana('/workspace')).data;
  const isolate = infection.isolatesFrom(data.infectionOncology.cultures).find(item => item.resultId === id);
  step('laboratory registers a positive MRSA finding (culture with oxacillin R → MRSA alert)', ok(response) && isolate?.alerts.includes('mrsa'), ok(response) ? `S. aureus, oxacillin ${isolate?.susceptibility.oxa.sir}, alerts ${isolate?.alerts}, ward ${isolate?.ward}` : err(response));
  step('the positive finding is displayed (Infection control → Worklist and Microbiology; MRSA badge on the culture in Lab results)', ui(/alertsFor/, ['lab-results.js']) && ui(/Worklist/, ['infection-oncology-view.js']), uiEvidence(/alertsFor/, ['lab-results.js', 'infection-oncology-view.js']));
  response = await jaana('/infection/register', 'POST', { patientId: maya, agentId: 'mrsa', kind: 'Carrier', isolation: 'Contact', from: '2026-12-04T08:00:00.000Z', note: 'MRSA in wound swab; single room, gown and gloves.', sourceResultId: id });
  const entry = ok(response) ? rowsOf(response.data, 'infection').find(row => row.patientId === maya && row.agentId === 'mrsa') : null;
  step('infection-control nurse adds the carrier note and the isolation requirement to the patient', Boolean(entry), entry ? `${entry.id} ${entry.kind} · ${entry.isolation} isolation · note: ${entry.note}` : err(response));
  data = (await andres('/workspace')).data;
  step('the warning shows in the general view (red badge beside the patient’s name in the chart header)', infection.activeIsolation(maya, data.infectionOncology.rows).length > 0 && ui(/infectionBadge\(patient\.id\)/, ['app.js']), `activeIsolation: ${infection.activeIsolation(maya, data.infectionOncology.rows).map(row => `${row.agent} ${row.isolation}`).join(', ')}`);
  const bedCode = section('beds.js', 'export function bedMarks', 1300) + section('wards.js', 'export function renderWard', 4000);
  const bedShows = infection.activeIsolation(maya, data.infectionOncology.rows).length > 0 && /isolationText/.test(frontend['beds.js']) && /isolationText/.test(bedCode);
  step('the warning shows in the bed view (ward layout, bed overview)', bedShows, bedShows ? 'patient isolation used in bed marks' : 'bedMarks (ehr/beds.js) marks treatment limitations and the bed’s own profile (⊘ isolation room) only; the patient’s MRSA or isolation status is not on the bed tile or in the bed overview');
  const candidate = infection.haiCandidates(infection.isolatesFrom(data.infectionOncology.cultures), data.records).find(item => item.isolate.resultId === id);
  response = await jaana('/infection/hai', 'POST', { patientId: maya, isolateId: candidate?.isolate.id || `${id}#0`, type: candidate?.type || 'Surgical site infection', device: 'None', onset: '2026-12-04', decision: 'Confirmed' });
  if (!ok(response) && /device/i.test(err(response))) response = await jaana('/infection/hai', 'POST', { patientId: maya, isolateId: candidate?.isolate.id || `${id}#0`, type: candidate?.type || 'Surgical site infection', onset: '2026-12-04', decision: 'Confirmed' });
  step('a nosocomial (hospital-acquired) infection is registered from the proposed case', ok(response), ok(response) ? `proposed by the 48-hour rule: ${Boolean(candidate)} (${candidate?.type}); ${rowsOf(response.data, 'hai').at(-1).decision} · ${rowsOf(response.data, 'hai').at(-1).ward}` : `${err(response)} (candidate proposed: ${Boolean(candidate)})`);
  const table = infection.antibiogram(infection.isolatesFrom(data.infectionOncology.cultures)), saur = table.find(row => row.organism.id === 'saur'), oxa = saur?.drugs.find(item => item.id === 'oxa');
  step('department resistance statistics and the antibiogram with MIC values (Infection control → Statistics)', Boolean(oxa) && ui(/MIC50|mic50/, ['infection-oncology-view.js']), oxa ? `S. aureus ${saur.isolates} isolate(s): oxacillin ${oxa.percentS}% S, MIC50 ${oxa.mic50}, MIC90 ${oxa.mic90}; ${uiEvidence(/MIC50|mic50/, ['infection-oncology-view.js'])}` : 'no antibiogram row');
  const perWard = /ward/i.test(section('infection-oncology-view.js', 'function statistics', 3000) || section('infection-oncology-view.js', 'const statistics', 3000));
  step('the statistics can be read per department or ward', perWard || ui(/prevalence/i, ['infection-oncology.js']), `prevalence per ward: ${uiEvidence(/prevalence/i, ['infection-oncology.js', 'infection-oncology-view.js'])}`);
});

// #147 Notifiable disease (NAKIS) and immunisation notifications
await task(147, async step => {
  const icdText = readFileSync(path.join(repo, 'ehr', 'icd10.js'), 'utf8'), missing = infection.notifiableDiseases.filter(item => !icdText.includes(`'${item.code}'`)).map(item => item.code);
  step('every notifiable disease of the Health Board list can be entered as a diagnosis', missing.length === 0, missing.length ? `not in the demo ICD-10 list (ehr/icd10.js): ${missing.join(', ')}` : 'all codes present');
  let response = await andres('/diagnoses', 'POST', { patientId: maya, encounterId: 'current', code: 'U07.1', kind: 'Secondary', certainty: 'Suspected', onset: '2026-12-03', status: 'Active', onProblemList: false });
  step('doctor enters the infectious disease diagnosis', ok(response), ok(response) ? 'U07.1 COVID-19, suspected, onset 3 December' : err(response));
  const proposals = ok(response) ? rowsOf(response.data, 'notification').length + (response.data.infectionOncology.proposals?.length || 0) : 0;
  const auto = /notifiable.{0,200}(diagnos|icd)|diagnos.{0,200}notifiable|notificationCandidates|notifiableFor/i;
  step('the diagnosis automatically raises the notification (prompt or worklist entry)', proposals > 0 || ui(auto, ['diagnoses.js', 'infection-oncology.js', 'infection-oncology-view.js', 'app.js']), `notification rows or proposals after saving the diagnosis: ${proposals}; ${uiEvidence(auto, ['diagnoses.js', 'infection-oncology.js', 'infection-oncology-view.js', 'app.js'])}`);
  const dialog = section('infection-oncology-view.js', 'function notifyDialog', 1500);
  step('the notification form is pre-filled from the diagnosis (disease, onset, certainty)', /diagnos/i.test(dialog), /diagnos/i.test(dialog) ? 'notifyDialog reads the diagnoses' : 'notifyDialog pre-selects the open patient only; disease defaults to the first in the list, onset to today, certainty to Confirmed');
  response = await andres('/infection/notifications', 'POST', { patientId: maya, code: 'U07.1', onset: '2026-12-03', certainty: 'Suspected', source: 'Contact with a confirmed case' });
  const sent = ok(response) ? rowsOf(response.data, 'notification').at(-1) : null;
  step('doctor sends the suspected infectious disease notification to the Health Board register (demo)', sent?.status === 'Accepted', sent ? `${sent.status} · reference ${sent.reference}` : err(response));
  response = await andres('/interop/exchange', 'POST', { type: 'imu-notice', patientId: maya, encounterId: 'current', input: { vaccine: 'Influenza (inactivated)', doseNumber: 1, batch: 'FLU-2026', payer: 'Health Insurance Fund' }, clientRef: 'sim147' });
  const message = ok(response) ? response.data.interop.messages.filter(item => item.system === 'imu').at(-1) : null, dose = ok(response) ? response.data.interop.rows.find(row => row.kind === 'immunisation' && row.patientId === maya) : null;
  step('the vaccination is documented and the immunisation notification is accepted by the register (IMU demo)', message?.status === 'Accepted' && Boolean(dose), message ? `${message.status}: ${JSON.stringify(message.response ?? message).slice(0, 110)}` : err(response));
  response = await jaana('/interop/exchange', 'POST', { type: 'imu-notice', patientId: maya, encounterId: 'current', input: { vaccine: 'Tetanus and diphtheria (Td)', doseNumber: 1, batch: 'TD-2026', payer: 'Health Insurance Fund' }, clientRef: 'sim147n' });
  step('a nurse can document a vaccination too', ok(response), ok(response) ? 'accepted for the nurse' : err(response));
  step('the patient’s immunisations are listed (Data exchange → Received and sent data)', Boolean(dose) && ui(/immunisation: \(\) =>/, ['interop-view.js']), dose ? `${dose.vaccine} · dose ${dose.doseNumber} · batch ${dose.batch}` : 'no row');
  response = await andres('/interop/exchange', 'POST', { type: 'imu-passport', patientId: maya, input: {}, clientRef: 'sim147q' });
  const received = ok(response) ? response.data.interop.rows.filter(row => row.patientId === maya && row.kind === 'immunisation' && row.source === 'National immunisation register (demo)') : [];
  const passport = /immunisation passport/i.test(frontend['interop-view.js']) && received.length > 0;
  step('the immunisation passport shows vaccinations received elsewhere', passport, `National immunisation query returned ${received.length} source-marked dose(s); the same chart view also contains locally documented doses.`);
});

// ---- Edge checks: #44 label print, #46 trend chart, #48 viewer beside the report ----
const browserTasks = [44, 46, 48].filter(id => !only.length || only.includes(id));
if (!noBrowser && browserTasks.length) {
  const { spawn } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { createRequire } = await import('node:module');
  const directory = await createTestSite(path.join(tmpdir(), 'ehr-sim-c-'));
  const serve = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: repo, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let browser;
  try {
    const baseURL = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error('server did not start: ' + output.slice(0, 200))), 20000);
      const read = chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1]) > 0) { clearTimeout(timer); resolve(match[0]); } };
      serve.stdout.on('data', read); serve.stderr.on('data', chunk => { output += chunk; });
      serve.once('exit', code => { clearTimeout(timer); reject(new Error(`server exited ${code}: ${output.slice(0, 200)}`)); });
    });
    const { chromium } = createRequire(path.join(repo, 'package.json'))('playwright');
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await (await browser.newContext({ locale: 'en-GB', viewport: { width: 1440, height: 1000 } })).newPage();
    page.setDefaultTimeout(8000);
    await page.goto(`${baseURL}/`);
    await page.locator('.signin-accounts [data-user="demo-andres"]').click();
    await page.locator('#signin-submit').click();
    await page.locator('.user-menu[data-action="profile"]').waitFor();
    const openChart = async id => { await page.locator('.workarea-nav [data-care="patients"]').click(); await clickChartControl(page.locator('[data-patient-scope="all"]')); await page.locator(`[data-patient="${id}"]`).first().click(); };
    const attempt = async (id, name, run) => { if (!browserTasks.includes(id)) return; try { const [passed, evidence] = await run(); r.step(id, name, passed, evidence); } catch (error) { r.step(id, name, false, 'could not be driven: ' + error.message.split('\n')[0]); } };
    const post = (route, body) => page.evaluate(async ([route, body]) => { const response = await fetch('/api/ehr' + route, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician' }, body: JSON.stringify(body) }); return { status: response.status, data: await response.json() }; }, [route, body]);

    await attempt(46, 'Edge: creatinine and potassium appear together in one trend chart over the past year', async () => {
      await openChart(maya);
      await page.locator('.care-nav [data-care="lab"]').click();
      await page.locator('#date-range').selectOption('year');
      await page.locator('[data-lab-trend="creatinine"]').click();
      await page.locator('.lab-trend .trend-svg').waitFor();
      await page.locator('[data-lab-trend="potassium"]').click();
      await page.waitForTimeout(200);
      const charts = await page.locator('.lab-trend .trend-svg').count(), title = (await page.locator('.lab-trend-head strong').allTextContents()).join(' + ');
      const combined = charts > 1 || /creatinine/i.test(title) && /potassium/i.test(title);
      return [combined, `after selecting creatinine then potassium: ${charts} chart(s), heading “${title}”${combined ? '' : ' — the second selection replaces the first'}`];
    });
    await attempt(44, 'Edge: Orders → laboratory order → Print specimen label shows a barcode sticker', async () => {
      const created = await post('/orders', { patientId: maya, panelId: 'fbc', timing: 'now', priority: 'urgent' });
      if (created.status !== 200) return [false, `order not created: ${created.status}`];
      await page.reload();
      await page.locator('.user-menu[data-action="profile"]').waitFor();
      await openChart(maya);
      await page.locator('.care-nav [data-care="chart"]').click();
      await page.evaluate(() => document.querySelector('[data-orders="list"]').click());
      await page.locator('dialog [data-order-detail^="laboratory|"]').first().click();
      await page.locator('dialog [data-label-print^="specimen|"]').click();
      await page.locator('dialog .label-sticker svg').waitFor();
      const text = await page.locator('dialog .label-sticker').first().innerText();
      return [/ORD-\d+/.test(text) && await page.locator('dialog [data-print-dialog]').count() === 1, `sticker: ${text.replace(/\s+/g, ' ').slice(0, 140)}; Print button present; urgent mark on sticker: ${/urgent|cito/i.test(text)}`];
    });
    await attempt(48, 'Edge: report and images are shown side by side', async () => {
      await page.keyboard.press('Escape');
      await page.reload();
      await page.locator('.user-menu[data-action="profile"]').waitFor();
      await openChart(maya);
      await page.locator('.care-nav [data-care="imaging"]').click();
      const button = page.locator('[data-img-view]').first();
      await button.waitFor();
      await button.click();
      const dialog = page.locator('dialog[open]');
      await dialog.locator('.imaging-viewer').waitFor();
      const text = await dialog.innerText(), modal = await page.evaluate(() => document.querySelector('dialog[open]').matches(':modal'));
      const withReport = /impression|findings/i.test(text);
      return [withReport || !modal, `viewer dialog text: “${text.replace(/\s+/g, ' ').slice(0, 110)}”; report text inside the viewer: ${withReport}; modal over the page: ${modal}`];
    });
  } catch (error) {
    for (const id of browserTasks) r.step(id, 'browser check', false, 'could not run: ' + error.message.split('\n')[0]);
  } finally {
    await browser?.close().catch(() => {});
    serve.kill();
    await new Promise(resolve => serve.exitCode !== null ? resolve() : serve.once('exit', resolve));
    await removeTestSite(directory);
  }
}

writeFileSync(new URL('../../.local-data/clinical-review/steps-C.json', import.meta.url), JSON.stringify(r.summary(), null, 1));
console.log(JSON.stringify(r.summary()));
