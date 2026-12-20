import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords, getDemoNow, tallinnDate } from '../ehr/model.js';
import {
  interpret, alertsFor, draftMicro, isolatesFrom, seedCultures, antibiogram, haiCandidates, activeIsolation, referenceFor, seedConfig, qualityFindings, checkCatalogue,
  cycleDates, nextMeeting, stepBlocked, parseSupportive, treatmentCalendar, draftDecision, highRiskReasons, worksheetAnalytics, guidelinesFor,
  draftInfection, healthBoardAnswer, registerCovers, replacedEntry, alertOrganismTasks, draftCourse,
} from '../ehr/infection-oncology.js';
import { cultureOrganisms } from '../ehr/nephrology.js';
import { collectionWard } from '../server/ehr-lab-results.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { resultEntry, handleLabClick, draftResult, microText } from '../ehr/lab-results.js';
import { h } from '../ehr/views.js';
import { bodySurface, chemotherapyDoses, chemotherapyCheck, reviseCycles, oncologySummary, infusionPaused, latestCycleLabs, startBlock } from '../ehr/chemotherapy.js';
import { roomContacts, carrierScreeningDue } from '../ehr/infection-oncology.js';
import { criticalFlag } from '../ehr/lab-results.js';
import { cohortAgent } from '../ehr/beds.js';
import { decisionSupport } from '../ehr/medication-chart.js';
import { draftPrescription } from '../ehr/model.js';

// The laboratory entry form as the browser builds it: its inputs and selects from resultEntry, filled in, then read by the
// same click handler the dialog uses. Returns the request body it would send (or the error it shows).
function submitLabForm(item, context, values, action) {
  const html = resultEntry(item, { h, num: String, records: [], acknowledgements: [], ...context }), fields = [];
  for (const [, input, select, inner = ''] of html.matchAll(/<input\b([^>]*)>|<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
    const tag = input === undefined ? 'select' : 'input', attrs = input ?? select;
    const attributes = Object.fromEntries([...attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, name, value = '']) => [name, value]));
    const selected = tag === 'select' && inner.match(/<option(?: value="([^"]*)")? selected>([^<]*)/);
    fields.push({ attributes, dataset: { microCdiff: attributes['data-micro-cdiff'] }, getAttribute: name => attributes[name], value: tag === 'select' ? (selected ? selected[1] ?? selected[2] : '') : attributes.value || '' });
  }
  const match = selector => { const [, id, name, prefix, value] = selector.match(/^(?:#(.+)|\[([\w-]+)(?:(\^?)="(.*)")?\])$/); return field => id ? field.attributes.id === id : value === undefined ? name in field.attributes : prefix ? field.attributes[name]?.startsWith(value) : field.attributes[name] === value; };
  for (const [selector, value] of Object.entries(values)) { const field = fields.find(match(selector)); assert.ok(field, `${selector} in ${html.slice(0, 300)}`); field.value = value; }
  const notice = { hidden: true, textContent: '' }, dialog = { querySelector: selector => selector === '#lab-result-error' ? notice : fields.find(match(selector)) || null, querySelectorAll: selector => fields.filter(match(selector)) };
  let body;
  handleLabClick({ dataset: { labResult: action } }, { ...context, item, dialog, saveChange: (route, sent) => { body = sent; } });
  return body || notice.textContent;
}

const maya = 'DEMO-2048', leo = 'DEMO-2051';
const labLead = { roles: ['laboratory'], admin: false, headOf: null, grants: ['manageLabCatalogues'], revokes: [], idleMinutes: null };

const io = data => data.infectionOncology;
const rowsOf = (data, type) => io(data).rows.filter(row => row.type === type);

test('simulation registry references use the year of transmission in Tallinn', () => {
  const patient = { personalCode: '99000000001' };
  const time = '2026-12-31T22:15:00Z';
  assert.equal(healthBoardAnswer(patient, 2, 'TA', time).reference, 'TA-2027-00002');
  assert.equal(healthBoardAnswer(patient, 3, 'VR', time).reference, 'VR-2027-00003');
});

test('infection surveillance retains the specimen ward across a transfer and discharge', () => {
  const transfer = '2026-12-04T08:10:00Z';
  const stay = { id: 'one', type: 'Inpatient', status: 'Active', start: '2026-12-02T06:00:00Z', location: 'ICU' };
  const record = { patient: { location: { ward: 'ICU' } }, encounters: [stay],
    events: [{ encounterId: 'one', time: transfer, wardFrom: 'Ward 4B', wardTo: 'ICU' }] };
  const ward = collectedAt => collectionWard(record, { encounterId: stay.id, collectedAt });
  assert.equal(ward('2026-12-04T07:05:00Z'), 'Ward 4B');
  assert.equal(ward(transfer), 'ICU');
  assert.equal(ward('2026-11-20T10:05:00Z'), '');
  Object.assign(stay, { end: '2026-12-05T12:00:00Z', status: 'Completed', dischargeLocation: { ward: 'ICU' } });
  record.patient.location = { ward: 'Ward 4A' };
  assert.equal(ward('2026-12-04T07:05:00Z'), 'Ward 4B');
  assert.equal(ward('2026-12-04T10:05:00Z'), 'ICU');
});

test('standalone stool assays release positive and negative findings without asserting a culture outcome', () => {
  const item = { id: 'ASSAY', patientId: maya, orderId: 'A', status: 'In progress', specimen: 'Stool', results: [] };
  const ctx = { h, num: String, records: [], acknowledgements: [], orders: [{ id: 'A', patientId: maya, testIds: ['cdiff'] }], labResults: [] };
  assert.doesNotMatch(resultEntry(item, ctx), /id="micro-growth"|data-micro-organism/);
  const submit = fields => submitLabForm(item, ctx, fields, 'release');
  assert.match(submit({}), /toxin A\/B/);
  const sent = submit({ '[data-micro-cdiff="toxin"]': 'Positive', '[data-micro-cdiff="pcr"]': 'Positive' });
  assert.equal(sent.micro.growth, null);
  const released = draftResult(['cdiff'], sent, true).micro;
  assert.equal(released.growth, null);
  assert.deepEqual(cultureOrganisms({ micro: released }), ['No culture linked']);
  for (const growth of [true, false]) {
    const payload = { micro: { ...sent.micro, growth } };
    assert.throws(() => draftResult(['cdiff'], payload, true), /stool assay/);
    assert.throws(() => draftResult(['cdiff'], payload, true, null, released), /stool assay/);
  }
  const legacy = { ...sent.micro, gram: 'Yeasts' };
  const existing = { id: item.id, patientId: item.patientId, status: 'Entered', micro: legacy };
  assert.match(resultEntry(item, { ...ctx, labResults: [existing] }), /id="micro-growth"/);
  assert.equal(draftResult(['cdiff'], { micro: legacy }, false, null, legacy).micro.gram, 'Yeasts');
  assert.deepEqual(released.cdiff, { toxin: 'Positive', pcr: 'Positive' });
  const result = microText(ctx, released);
  assert.doesNotMatch(result, /growth/i);
  assert.match(result, /Toxin A\/B/);
  assert.deepEqual(isolatesFrom([{ id: item.id, micro: released, status: 'Released' }]).map(row => row.alerts), [['cdiff']]);
  const negative = submit({ '[data-micro-cdiff="pcr"]': 'Negative' });
  assert.deepEqual(draftResult(['cdiff'], negative, true).micro.organisms, []);
  assert.throws(() => draftResult(['cdiff'], { micro: { ...sent.micro, material: 'Urine' } }, true), /stool assay/);
  assert.throws(() => draftResult(['cdiff'], { micro: { ...sent.micro, organisms: [{ organismId: 'cdif' }] } }, true), /stool assay/);
  assert.throws(() => draftResult(['cdiff'], { micro: { ...sent.micro, cdiff: { pcr: 'unknown' } } }, true), /positive or negative/);
  assert.throws(() => draftResult(['culture'], sent, true), /growth or no growth/);
});

test('microbiology, infection, oncology and laboratory rules', () => {
  assert.deepEqual([interpret('cro', 1), interpret('cro', 2), interpret('cro', 4)], ['S', 'I', 'R']);
  assert.deepEqual(alertsFor({ organismId: 'saur', susceptibility: { oxa: { sir: 'R' } } }), ['mrsa']);
  assert.deepEqual(alertsFor({ organismId: 'kpne', susceptibility: { cro: { sir: 'R' }, mem: { sir: 'R' } } }), ['cpe'], 'Carbapenem resistance is CPE, not ESBL');
  const micro = { material: 'Urine', growth: true, organisms: [{ organismId: 'efcm', quantity: 'Heavy growth', mic: { amp: 16, van: 8 } }] };
  assert.deepEqual(draftMicro({ micro }).micro.organisms[0].susceptibility.van, { mic: 8, sir: 'R' });
  // A blank antibiotic was not tested; S/I/R may be entered without an MIC, but not both; unknown keys are refused, not dropped.
  assert.deepEqual(Object.keys(draftMicro({ micro }, true).micro.organisms[0].susceptibility), ['amp', 'van']);
  assert.deepEqual(draftMicro({ micro: { ...micro, organisms: [{ ...micro.organisms[0], mic: { amp: 16 }, sir: { van: 'R' } }] } }, true).micro.organisms[0].susceptibility, { amp: { mic: 16, sir: 'R' }, van: { sir: 'R' } });
  assert.throws(() => draftMicro({ micro: { ...micro, organisms: [{ ...micro.organisms[0], sir: { van: 'R' } }] } }), /not both/);
  // Toxin/PCR results and positive bottles are not quantified: a blank amount is kept out of the report.
  // Positive sets on a multi-set blood culture: kept with growth, refused without growth or above the total.
  assert.equal(draftMicro({ micro: { material: 'Blood culture', growth: true, organisms: [], gram: 'Gram-positive cocci in clusters', positiveSets: '1/2' } }, true).micro.positiveSets, '1/2');
  assert.throws(() => draftMicro({ micro: { material: 'Blood culture', growth: false, organisms: [], positiveSets: '1/2' } }, true), /sets grew/);
  assert.throws(() => draftMicro({ micro: { material: 'Blood culture', growth: true, organisms: [], gram: 'Yeasts', positiveSets: '3/2' } }, true), /sets grew/);
  assert.equal('quantity' in draftMicro({ micro: { material: 'Stool', growth: true, organisms: [{ organismId: 'cdif', quantity: '' }], comment: 'Toxin A/B positive' } }, true).micro.organisms[0], false);
  assert.throws(() => draftMicro({ micro: { ...micro, organisms: [{ ...micro.organisms[0], quantity: 'Lots' }] } }), /amount of growth/);
  assert.throws(() => draftMicro({ micro: { ...micro, organisms: [{ ...micro.organisms[0], sir: { lzd: 'X' } }] } }), /S, I or R/);
  assert.throws(() => draftMicro({ micro: { ...micro, organisms: [{ organismId: 'efcm', quantity: 'Heavy growth', susceptibility: { van: { mic: 8 } } }] } }), /not susceptibility/);
  assert.deepEqual(alertsFor({ organismId: 'saur', susceptibility: draftMicro({ micro: { ...micro, organisms: [{ organismId: 'saur', quantity: 'Heavy growth', sir: { oxa: 'R' } }] } }).micro.organisms[0].susceptibility }), ['mrsa'], 'MRSA from an oxacillin R without MIC');
  assert.deepEqual([interpret('rif', 0.06), interpret('rif', 0.5), interpret('dox', 2), interpret('dox', 4)], ['S', 'R', 'I', 'R']);
  // Growth may stay undecided in a saved draft, not at release; growth without an identified organism is preliminary and needs the finding.
  const undecided = { material: 'Blood culture', growth: null, organisms: [] };
  assert.equal(draftMicro({ micro: undecided }).micro.growth, null);
  assert.throws(() => draftMicro({ micro: undecided }, true), /growth or no growth/);
  assert.throws(() => draftMicro({ micro: { ...undecided, growth: true } }, true), /preliminary finding/);
  assert.equal(draftMicro({ micro: { ...undecided, growth: true, comment: 'Gram-positive cocci in clusters, identification to follow' } }, true).micro.preliminary, true);
  assert.equal(draftMicro({ micro: { ...undecided, growth: true, organisms: [{ organismId: 'saur', quantity: 'Heavy growth' }], comment: 'Susceptibility to follow' } }, true).micro.preliminary, true);
  assert.equal(draftMicro({ micro }, true).micro.preliminary, undefined);
  assert.throws(() => draftMicro({ micro: { ...micro, organisms: [{ ...micro.organisms[0], mic: { mem: 1 } }] } }), /only for the tested/);
  assert.deepEqual(draftMicro({ micro: { material: 'Urine', growth: false, organisms: [] } }, true).micro.organisms, []);

  // Cumulative antibiogram counts the first isolate per patient and organism; the HAI rule needs 48 h after admission.
  const isolates = isolatesFrom(seedCultures), ecoli = antibiogram(isolates).find(row => row.organism.id === 'ecoli');
  assert.equal(ecoli.isolates, 1);
  assert.equal(antibiogram(isolates, { from: '2026-12-01' }).find(row => row.organism.id === 'ecoli').drugs.find(item => item.id === 'cro').percentS, 0);
  const candidates = haiCandidates(isolates, patientRecords);
  assert.deepEqual(candidates.map(item => [item.isolate.resultId, item.type]).sort(), [['MB-SEED-3', 'Urinary tract infection'], ['MB-SEED-4', 'Bloodstream infection']], 'Screening swabs and outpatient cultures are not proposed');
  assert.deepEqual(activeIsolation(leo, [{ id: 'x', type: 'infection', kind: 'Carrier', patientId: leo, agentId: 'mrsa', isolation: 'Contact', from: '2026-11-29T10:00:00Z', to: null, status: 'Active' }]).map(row => row.agent), ['MRSA']);

  // Reference range by analyser, sex and age; the catalogue interval otherwise.
  const female = patientRecords[0].patient, male = patientRecords.find(record => record.patient.id === leo).patient;
  assert.deepEqual([referenceFor('hb', 'sysmex', female, seedConfig.referenceRanges).low, referenceFor('hb', 'sysmex', male, seedConfig.referenceRanges).low], [117, 134]);
  assert.equal(referenceFor('hb', 'cobas', male, seedConfig.referenceRanges).basis, 'Catalogue default');
  assert.deepEqual(qualityFindings({ 'Haemolysis index': 120 }, ['potassium'], seedConfig.qualityRules).map(item => item.action), ['Cancel and collect a new sample']);
  assert.deepEqual(qualityFindings({ 'Haemolysis index': 120 }, ['crp'], seedConfig.qualityRules), []);
  assert.throws(() => checkCatalogue('referenceRanges', [{ ...seedConfig.referenceRanges[0], low: 200 }]), /below high/);
  assert.throws(() => checkCatalogue('guidelines', [{ label: 'x', url: 'javascript:alert(1)' }]), /https/);
  // Guidelines tied to ICD-10 prefixes are offered beside matching diagnoses; codes are optional.
  const tied = checkCatalogue('guidelines', [{ label: 'COPD', url: 'https://example.org/copd', codes: 'J44, J45.9' }, { label: 'General', url: 'https://example.org/general' }]);
  assert.deepEqual(tied.map(item => item.codes), ['J44, J45.9', '']);
  assert.deepEqual([guidelinesFor(tied, 'J44.1').map(item => item.label), guidelinesFor(tied, 'J45.0'), guidelinesFor(tied, 'I10')], [['COPD'], [], []]);
  assert.throws(() => checkCatalogue('guidelines', [{ label: 'x', url: 'https://example.org', codes: 'COPD' }]), /ICD-10/);
  assert.throws(() => checkCatalogue('stains', [seedConfig.stains[0], seedConfig.stains[0]]), /once/);

  // Oncology: cycle days skip weekends, boards meet weekly, decision-gated steps.
  assert.deepEqual(cycleDates('2026-12-05', 21, 2), ['2026-12-07', '2026-12-28']);
  assert.equal(nextMeeting('thoracic', '2026-12-04T10:30:00+02:00'), '2026-12-08T14:00:00+02:00');
  assert.ok(stepBlocked({ requiresDecision: true }, [{ decision: null }]));
  assert.ok(!stepBlocked({ requiresDecision: true }, [{ decision: { signedAt: 'x' } }]));
  assert.throws(() => draftDecision({ treatments: ['Surgery'], decision: 'Lobectomy', radiotherapy: { site: 'x' } }), /need radiotherapy/);
  const board = { type: 'board', patientId: leo, boardId: 'thoracic', meeting: '2026-12-08T14:00:00+02:00', decision: { signedAt: 'x', radiotherapy: { site: 'Lung', doseGy: 60, fractions: 3, linac: 'Linac 1', start: '2026-12-11' } }, delivered: 1 };
  assert.deepEqual(treatmentCalendar([board], leo, '2026-12-04').map(item => item.date), ['2026-12-14', '2026-12-15'], 'Delivered fractions and weekends are not listed');
  const booked = [{ id: 'A1', patientId: leo, reason: 'Radiotherapy fraction 1/3', start: '2026-12-10T06:00:00.000Z', status: 'Booked' }, { id: 'A2', patientId: leo, reason: 'Radiotherapy fraction 2/3', start: '2026-12-14T07:15:00.000Z', status: 'Booked' }, { id: 'A3', patientId: leo, reason: 'Radiotherapy fraction 3/3', start: '2026-12-15T06:00:00.000Z', status: 'Cancelled' }];
  assert.deepEqual(treatmentCalendar([board], leo, '2026-12-04', booked).map(item => [item.date, item.time]), [['2026-12-14', '09:15']], 'Booked sessions replace the derived ones; delivered and cancelled sessions are not listed');
  assert.deepEqual(highRiskReasons(patientRecords.find(record => record.patient.id === leo), [{ patientId: leo, status: 'Planned' }]), ['Planned or active chemotherapy']);
  const analytics = worksheetAnalytics([{ label: 'Histology (biopsy)', tests: ['Histology'], status: 'Released', statusBy: 'A', statusAt: '2026-12-04T08:00:00Z' }], [{ releasedBy: 'A', releasedAt: '2026-12-04T08:00:00Z' }]);
  assert.deepEqual([analytics.byType.Pathology.released, analytics.byPerson.A.released, analytics.byDay['2026-12-04']], [1, 1, 1]);
});

test('register: partial first detection, carrier → infection upgrade, alert organism tasks', () => {
  const base = { agentId: 'mrsa', kind: 'Carrier', isolation: 'Contact', from: '2026-12-01T08:00:00Z' }, now = '2026-12-10T10:00:00Z';
  assert.deepEqual(['2025', '2025-03', '2025-03-05'].map(firstDetected => draftInfection({ ...base, firstDetected }, now).firstDetected), ['2025', '2025-03', '2025-03-05']);
  for (const firstDetected of ['2025-13', '2027', '03/2025']) assert.throws(() => draftInfection({ ...base, firstDetected }, now), /first detection/);
  assert.equal(draftInfection({ ...base, kind: 'Suspected', agentId: 'cdiff', isolation: 'Enteric' }, now).isolation, 'Enteric');
  const carrier = { id: 'INF-1', type: 'infection', patientId: 'P', agentId: 'mrsa', kind: 'Carrier', status: 'Active', from: '2025-03-01T00:00:00Z', to: null };
  const blood = { patientId: 'P', resultId: 'R1', material: 'Blood culture', time: '2026-12-12T10:00:00Z', alerts: ['mrsa'] }, swab = { ...blood, material: 'Nasal screening swab' };
  assert.deepEqual([registerCovers(carrier, blood), registerCovers(carrier, swab), registerCovers({ ...carrier, kind: 'Infection' }, blood)], [false, true, true], 'A clinical isolate asks to change carriage to infection');
  assert.equal(replacedEntry([carrier], 'P', { agentId: 'mrsa', kind: 'Infection' }), carrier);
  assert.equal(replacedEntry([carrier], 'P', { agentId: 'mrsa', kind: 'Carrier' }), null, 'Same status is not an upgrade');
  const result = { id: 'L1', patientId: 'P', status: 'Released', version: 1, time: blood.time, micro: { material: 'Stool', growth: true, organisms: [{ organismId: 'cdif', susceptibility: {} }] } };
  const tasks = alertOrganismTasks(result, null, ['demo-x', 'demo-siim', 'demo-siim', null], now);
  assert.deepEqual(tasks.map(task => [task.assignedTo, task.kind, task.body]), [['demo-x', 'review', 'Stool: Clostridioides difficile'], ['demo-siim', 'review', 'Stool: Clostridioides difficile']]);
  assert.deepEqual(alertOrganismTasks({ ...result, version: 2, status: 'Amended' }, result, ['demo-x'], now), [], 'An amendment with the same alert does not repeat the tasks');
  assert.deepEqual(alertOrganismTasks({ ...result, status: 'Entered' }, null, ['demo-x'], now), [], 'Unreleased results stay in the laboratory');
});

test('infection register, HAI assessment, notification, prevention bundle and catalogues through the API', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jamie = await app.as('demo-jaana'), kai = await app.as('demo-kai'), lab = await app.as('demo-anneli');
    let data = (await alex('/workspace')).data;
    assert.deepEqual(rowsOf(data, 'infection').map(row => row.agentId), ['mrsa'], 'Seeded MRSA carrier');
    assert.ok(io(data).cultures.some(row => row.id === 'MB-SEED-4'));

    const entry = { patientId: maya, agentId: 'esbl', kind: 'Infection', isolation: 'Contact', from: '2026-12-04T08:00:00.000Z', sourceResultId: 'MB-SEED-4' };
    assert.equal((await kai('/infection/register', 'POST', entry)).status, 403, 'Students read only');
    assert.equal((await jamie('/infection/register', 'POST', { ...entry, from: '2027-01-01T00:00:00Z' })).status, 400, 'No future start');
    let response = await jamie('/infection/register', 'POST', entry);
    assert.equal(response.status, 200);
    assert.equal((await jamie('/infection/register', 'POST', entry)).status, 409, 'One open entry per agent');
    const row = rowsOf(response.data, 'infection').find(item => item.agentId === 'esbl');
    assert.equal(row.encounterId, 'current');
    assert.equal((await jamie(`/infection/register/${row.id}`, 'POST', { to: '2026-12-01T00:00:00Z', expectedVersion: 1 })).status, 400, 'End after start');
    assert.equal((await jamie(`/infection/register/${row.id}`, 'POST', { to: '2026-12-10T00:00:00Z', expectedVersion: 9 })).status, 409, 'Stale version');
    response = await jamie(`/infection/register/${row.id}`, 'POST', { to: '2026-12-10T00:00:00Z', expectedVersion: 1 });
    // Leo's seeded MRSA carriage becomes an infection: the carrier entry closes, isolation continues in the new entry.
    const upgraded = await jamie('/infection/register', 'POST', { patientId: leo, agentId: 'mrsa', kind: 'Infection', isolation: 'Contact', from: '2026-12-02T08:00:00Z', sites: 'Nose, groin', firstDetected: '2026-11' });
    assert.equal(upgraded.status, 200, JSON.stringify(upgraded.data));
    const leoRows = rowsOf(upgraded.data, 'infection').filter(item => item.patientId === leo);
    assert.ok(leoRows.find(item => item.id === 'INF-SEED-1').to, 'Carrier entry closed');
    assert.deepEqual(leoRows.filter(item => !item.to).map(item => [item.kind, item.sites, item.firstDetected]), [['Infection', 'Nose, groin', '2026-11']]);
    assert.equal((await jamie('/infection/register', 'POST', { patientId: leo, agentId: 'mrsa', kind: 'Carrier', isolation: 'Contact', from: '2026-12-02T08:00:00Z' })).status, 409, 'No downgrade while infection is open');
    assert.equal(response.status, 200);
    assert.equal(rowsOf(response.data, 'infection').find(item => item.id === row.id).to, '2026-12-10T00:00:00.000Z');

    // HAI: assess the proposed bloodstream infection once.
    const hai = { patientId: maya, isolateId: 'MB-SEED-4#0', type: 'Bloodstream infection', device: 'Central venous catheter', onset: '2026-12-04', decision: 'Confirmed' };
    response = await jamie('/infection/hai', 'POST', hai);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(rowsOf(response.data, 'hai')[0].ward, 'Ward 4B');
    assert.equal((await alex('/infection/hai', 'POST', hai)).status, 409);
    assert.equal((await alex('/infection/hai', 'POST', { ...hai, isolateId: 'MB-SEED-2#0', patientId: maya })).status, 400, 'Isolate of another patient');

    // Notification: doctors only; the Health Board mock accepts with a reference.
    const notification = { patientId: maya, code: 'A04.7', onset: '2026-12-03', certainty: 'Confirmed' };
    assert.equal((await jamie('/infection/notifications', 'POST', notification)).status, 403);
    response = await alex('/infection/notifications', 'POST', notification);
    assert.equal(response.status, 200);
    const sent = rowsOf(response.data, 'notification')[0];
    assert.deepEqual([sent.status, /^TA-2026-\d{5}$/.test(sent.reference)], ['Accepted', true]);
    assert.match(rowsOf(response.data, 'message').find(item => item.id === sent.messageId).text, /DG1\|1\|\|A04\.7/);

    // High-risk rule: no bundle without a reason; Leo becomes high-risk once chemotherapy is planned.
    assert.equal((await jamie('/infection/bundles', 'POST', { patientId: leo })).status, 409);
    assert.equal((await alex('/oncology/courses', 'POST', { patientId: leo, protocolId: 'CARBO-PEM', start: '2026-12-07', cycles: 4, heightCm: 178 })).status, 200, 'Pemetrexed is dosed per m², so the height is needed');
    response = await jamie('/infection/bundles', 'POST', { patientId: leo });
    assert.equal(response.status, 200);
    const bundle = rowsOf(response.data, 'bundle')[0];
    assert.equal((await jamie('/infection/bundles', 'POST', { patientId: leo })).status, 409, 'One open bundle');
    response = await jamie(`/infection/bundles/${bundle.id}`, 'POST', { item: 0, done: true, expectedVersion: 1 });
    assert.equal(rowsOf(response.data, 'bundle')[0].items[0].doneBy, 'Jaana Ilves');

    // Catalogues: administrators edit the hygiene book and guidelines; laboratory staff the laboratory catalogues.
    const guidelines = [{ label: 'Local guideline', url: 'https://example.org/abx' }];
    assert.equal((await jamie('/io-config/guidelines', 'POST', { items: guidelines, expectedVersion: 0 })).status, 403);
    assert.equal((await alex('/io-config/stains', 'POST', { items: seedConfig.stains, expectedVersion: 0 })).status, 403);
    assert.equal((await alex('/io-config/guidelines', 'POST', { items: guidelines, expectedVersion: 0 })).status, 200);
    assert.equal((await alex('/io-config/guidelines', 'POST', { items: guidelines, expectedVersion: 0 })).status, 409);
    const stains = [...seedConfig.stains, { code: 'ZN', label: 'Ziehl–Neelsen', service: '66102' }];
    // a regular laboratory specialist reads the catalogues; the laboratory lead (granted manageLabCatalogues) changes them.
    assert.equal((await lab('/io-config/stains', 'POST', { items: stains, expectedVersion: 0 }, 'laboratory')).status, 403);
    assert.equal((await alex('/admin/users/demo-anneli', 'PUT', labLead)).status, 200);
    response = await lab('/io-config/stains', 'POST', { items: stains, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200);
    assert.equal(io(response.data).config.stains.at(-1).code, 'ZN');

    // Reset clears the workstream's rows and keeps the seeds and the edited catalogues.
    assert.equal((await alex('/reset', 'POST', { reason: 'Test reset' })).status, 200);
    data = (await alex('/workspace')).data;
    assert.deepEqual([rowsOf(data, 'infection').length, rowsOf(data, 'hai').length, io(data).config.versions.guidelines], [1, 0, 1]);
  } finally { await app.close(); }
});

test('oncology pathway status changes reject repeated or stale saves without creating extra revisions', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const created = await doctor('/oncology/pathways', 'POST', { patientId: maya });
    const pathway = rowsOf(created.data, 'pathway').find(row => row.patientId === maya);
    const route = `/oncology/pathways/${pathway.id}/step`;
    assert.equal((await doctor(route, 'POST', { stepId: 'staging', status: 'Pending', expectedVersion: 1 })).status, 400);
    const change = { stepId: 'staging', status: 'Not needed', expectedVersion: 1 };
    const saves = await Promise.all([doctor(route, 'POST', change), doctor(route, 'POST', change)]);
    assert.deepEqual(saves.map(result => result.status).sort(), [200, 409]);
    assert.equal((await doctor(route, 'POST', { ...change, expectedVersion: 2 })).status, 400);
    let response = await doctor('/workspace');
    let current = rowsOf(response.data, 'pathway').find(row => row.id === pathway.id);
    assert.equal(current.version, 2);
    assert.equal(current.steps.find(step => step.id === 'staging').status, 'Not needed');
    const history = (await doctor(`/patients/${maya}/history`)).data.history.filter(item => item.entityId === pathway.id);
    assert.equal(history.filter(item => item.action === 'pathway.step-updated').length, 1);
    response = await doctor(route, 'POST', { stepId: 'staging', status: 'Pending', expectedVersion: 2 });
    assert.equal(response.status, 200, 'A deliberate change may reopen the step');
    current = rowsOf(response.data, 'pathway').find(row => row.id === pathway.id);
    assert.equal(current.steps.find(step => step.id === 'staging').status, 'Pending');
    assert.equal(current.version, 3);
  } finally { await app.close(); }
});

test('oncology: staging revision, tumour board decision to the registry and radiotherapy systems, pathway gate, cycles and calendar', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jamie = await app.as('demo-jaana');
    const staging = { patientId: maya, code: 'C18.7', basis: 'Clinical', t: 'T3', n: 'N1', m: 'M0', stage: 'IIIB', date: '2026-12-03' };
    assert.equal((await jamie('/oncology/staging', 'POST', staging)).status, 403);
    assert.equal((await alex('/oncology/boards', 'POST', { patientId: maya, boardId: 'gi', question: 'Plan?' })).status, 409, 'Staging comes first');
    let response = await alex('/oncology/staging', 'POST', staging);
    const tnm = rowsOf(response.data, 'staging').find(row => row.patientId === maya);
    response = await alex('/oncology/staging', 'POST', { ...staging, id: tnm.id, expectedVersion: 1, basis: 'Pathological', t: 'T2' });
    assert.equal(response.status, 200);
    const history = (await alex(`/patients/${maya}/history`)).data.history.filter(item => item.entityId === tnm.id);
    assert.deepEqual(history.map(item => [item.action, item.before?.t ?? null]), [['staging.updated', 'T3'], ['staging.created', null]]);
    assert.equal((await alex('/oncology/performance', 'POST', { patientId: maya, scale: 'Karnofsky', score: 75, time: '2026-12-04T07:00:00Z' })).status, 400);
    assert.equal((await alex('/oncology/performance', 'POST', { patientId: maya, scale: 'Karnofsky', score: 80, time: '2026-12-04T07:00:00Z' })).status, 200);

    response = await alex('/oncology/boards', 'POST', { patientId: maya, boardId: 'gi', question: 'Adjuvant treatment?' });
    const board = rowsOf(response.data, 'board').find(row => row.patientId === maya);
    assert.deepEqual([board.meeting, board.summary.tnm, board.summary.performance], ['2026-12-10T14:00:00+02:00', 'pT2 pN1 M0 · IIIB', 'Karnofsky 80']);

    // Pathway: decision-gated steps wait for the signed decision.
    response = await alex('/oncology/pathways', 'POST', { patientId: maya });
    const pathway = rowsOf(response.data, 'pathway').find(row => row.patientId === maya);
    assert.equal((await alex(`/oncology/pathways/${pathway.id}/step`, 'POST', { stepId: 'line', status: 'Done', expectedVersion: 1 })).status, 409);
    assert.equal((await alex(`/oncology/pathways/${pathway.id}/step`, 'POST', { stepId: 'staging', status: 'Done', expectedVersion: 1 })).status, 200);

    const radiotherapy = { site: 'Pelvis', doseGy: 50, fractions: 3, technique: 'VMAT', imaging: 'Planning CT', linac: 'Linac 1', start: '2026-12-07' };
    assert.equal((await alex(`/oncology/boards/${board.id}/decision`, 'POST', { treatments: ['Chemoradiotherapy'], decision: 'Neoadjuvant', expectedVersion: 1 })).status, 400, 'Radiotherapy needs its prescription');
    response = await alex(`/oncology/boards/${board.id}/decision`, 'POST', { treatments: ['Chemoradiotherapy'], decision: 'Neoadjuvant chemoradiotherapy, then surgery.', radiotherapy, expectedVersion: 1 });
    assert.equal(response.status, 200);
    let messages = rowsOf(response.data, 'message').filter(row => row.sourceId === board.id);
    assert.deepEqual(messages.map(row => [row.system, row.event, row.status]).sort(), [['Cancer registry', 'MDM^T02', 'Accepted'], ['RT planning', 'ORM^O01', 'Accepted'], ['RT record and verify', 'ORM^O01', 'Accepted']]);
    assert.equal((await alex(`/oncology/pathways/${pathway.id}/step`, 'POST', { stepId: 'line', status: 'Done', expectedVersion: 2 })).status, 200);

    // A resource change is sent again; a delivered fraction comes back with its billing code.
    response = await alex(`/oncology/boards/${board.id}/radiotherapy`, 'POST', { radiotherapy: { ...radiotherapy, linac: 'Linac 2' }, expectedVersion: 2 });
    assert.equal(response.status, 200);
    assert.equal(rowsOf(response.data, 'message').filter(row => row.event === 'ORM^O01^XO').length, 2);
    response = await jamie(`/oncology/boards/${board.id}/delivery`, 'POST', { expectedVersion: 3 });
    assert.equal(rowsOf(response.data, 'board').find(row => row.id === board.id).delivered, 1);
    assert.match(rowsOf(response.data, 'message').find(row => row.event === 'DFT^P03').text, /FT1\|.*7501/);
    await jamie(`/oncology/boards/${board.id}/delivery`, 'POST', { expectedVersion: 4 });
    assert.equal((await alex(`/oncology/boards/${board.id}/radiotherapy`, 'POST', { radiotherapy: { ...radiotherapy, linac: 'Linac 2', fractions: 1 }, expectedVersion: 5 })).status, 400, 'No fewer fractions than delivered');

    // Course cycles and the calendar sent to the patient portal.
    response = await alex('/oncology/courses', 'POST', { patientId: maya, protocolId: 'FOLFOX', start: '2026-12-04', cycles: 2, heightCm: 170, weightKg: 70 });
    const course = rowsOf(response.data, 'course').find(row => row.patientId === maya);
    assert.equal((await jamie(`/oncology/courses/${course.id}/cycle`, 'POST', { number: 2, status: 'Given', expectedVersion: 1 })).status, 409, 'Not before its day');
    assert.equal((await jamie(`/oncology/courses/${course.id}/cycle`, 'POST', { number: 1, status: 'Given', expectedVersion: 1 })).status, 409, 'Cannot bypass the clinical, pharmacy and administration checks');
    const pharmacist = await app.as('demo-apteek');
    await pharmacist(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } });
    const update = async (action, body, who = alex) => {
      const current = rowsOf((await alex('/workspace')).data, 'course').find(row => row.id === course.id);
      const result = await who(`/oncology/courses/${course.id}/${action}`, 'POST', { ...body, expectedVersion: current.version });
      assert.equal(result.status, 200, result.data.error); return result;
    };
    response = await update('precheck', { number: 1, neutrophils: 2, platelets: 200, egfr: 80, toxicity: 'Reviewed, proceed', dosePercent: 100 });
    const products = rowsOf(response.data, 'course').find(row => row.id === course.id).cycles[0].dosePlan;
    await update('pharmacy', { number: 1, note: 'Checked' }, pharmacist);
    // a start needs a signed-in second checker; an event may be documented late, never in the future.
    const startBody = { number: 1, drugId: products[0].id, action: 'start', wristband: maya, barcode: products[0].barcode };
    const current = () => alex('/workspace').then(result => rowsOf(result.data, 'course').find(row => row.id === course.id).version);
    assert.equal((await jamie(`/oncology/courses/${course.id}/administer`, 'POST', { ...startBody, expectedVersion: await current() })).status, 409, 'A start without a second checker is refused');
    assert.equal((await jamie(`/oncology/courses/${course.id}/administer`, 'POST', { ...startBody, secondCheckerId: 'demo-andres', secondPassword: 'wrong', expectedVersion: await current() })).status, 409, 'The second checker must sign in');
    assert.equal((await jamie(`/oncology/courses/${course.id}/administer`, 'POST', { ...startBody, secondCheckerId: 'demo-andres', secondPassword: demoPassword, time: new Date(Date.parse(getDemoNow()) + 3600000).toISOString(), expectedVersion: await current() })).status, 400, 'No future event time');
    const late = new Date(Date.parse(getDemoNow()) - 30 * 60000).toISOString();
    for (const product of products) for (const action of ['start', 'stop']) await update('administer', { number: 1, drugId: product.id, action, wristband: maya, barcode: product.barcode, ...(action === 'start' ? { secondCheckerId: 'demo-andres', secondPassword: demoPassword, time: late } : {}) }, jamie);
    const given = rowsOf((await alex('/workspace')).data, 'course').find(row => row.id === course.id).cycles[0].administrations.find(item => item.action === 'start');
    assert.equal(given.at, late); assert.equal(given.secondChecker.id, 'demo-andres'); assert.ok(given.recordedAt);
    response = await update('cycle', { number: 1, status: 'Given' }, jamie);
    assert.equal(rowsOf(response.data, 'course').find(row => row.id === course.id).status, 'Active');
    response = await jamie('/oncology/calendar', 'POST', { patientId: maya });
    assert.equal(response.status, 200);
    assert.match(rowsOf(response.data, 'message').find(row => row.system === 'Patient portal').text, /SCH\|1/);
  } finally { await app.close(); }
});

test('laboratory: microbiology result, method reference range, collector, quality cancellation, pathology case and archive', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    assert.equal((await alex('/admin/users/demo-anneli', 'PUT', labLead)).status, 200);
    const order = async body => { const response = await alex('/orders', 'POST', { patientId: maya, timing: 'now', priority: 'routine', ...body }); return response.data.orders.at(-1); };
    const status = (id, value, caller = lab, role = 'laboratory') => caller('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status: value }, role);
    const ready = async id => { await status(id, 'Collected', alex, 'clinician'); await status(id, 'Specimen received'); await status(id, 'In progress'); };

    // Placer and collector stay on the work item.
    const fbc = await order({ panelId: 'fbc' }), fbcId = `order:${maya}:${fbc.id}`;
    assert.deepEqual([fbc.placedBy, fbc.placerWardId], ['Andres Mägi', '4b']);
    await ready(fbcId);
    let data = (await lab('/workspace', 'GET', undefined, 'laboratory')).data;
    assert.equal(data.staffUpdates.find(item => item.id === fbcId).collectedBy, 'Andres Mägi');
    const values = { hb: 110, wbc: 6, plt: 200, rbc: 4, hct: 38, mcv: 90, mch: 30, mchc: 330, rdw: 13 };
    assert.equal((await lab(`/lab-results/${encodeURIComponent(fbcId)}/release`, 'POST', { patientId: maya, values, analyserId: 'nope', expectedVersion: 0 }, 'laboratory')).status, 400);
    let response = await lab(`/lab-results/${encodeURIComponent(fbcId)}/release`, 'POST', { patientId: maya, values, analyserId: 'sysmex', expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200);
    const released = response.data.labResults.find(row => row.id === fbcId);
    assert.deepEqual([released.references.hb.low, released.references.hb.high, released.references.hb.basis], [117, 153, 'Female · 18–120']);
    assert.equal(response.data.staffUpdates.find(item => item.id === fbcId).collectedBy, 'Andres Mägi', 'Release keeps the collector');
    // Changing the range catalogue later does not change the stored result.
    const ranges = seedConfig.referenceRanges.map(item => item.testId === 'hb' && item.sex === 'Female' ? { ...item, low: 100 } : item);
    response = await lab('/io-config/referenceRanges', 'POST', { items: ranges, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.data.labResults.find(row => row.id === fbcId).references.hb.low, 117);

    // Culture: structured organisms with MIC and S/I/R; the released isolate joins infection control.
    const culture = await order({ testIds: ['culture'] }), cultureId = `order:${maya}:${culture.id}`;
    await ready(cultureId);
    const micro = { material: 'Wound swab', growth: true, organisms: [{ organismId: 'saur', quantity: 'Heavy growth', mic: { oxa: 4, cli: 0.12, sxt: 1, cip: 0.5, van: 1, lzd: 2 } }] };
    assert.equal((await lab(`/lab-results/${encodeURIComponent(cultureId)}/release`, 'POST', { patientId: maya, values: { culture: 1 }, expectedVersion: 0 }, 'laboratory')).status, 400);
    response = await lab(`/lab-results/${encodeURIComponent(cultureId)}/release`, 'POST', { patientId: maya, micro, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200);
    data = (await alex('/workspace')).data;
    const isolate = isolatesFrom(io(data).cultures).find(item => item.resultId === cultureId);
    assert.deepEqual([isolate.ward, isolate.susceptibility.oxa.sir, isolate.alerts], ['Ward 4B', 'R', ['mrsa']]);
    const siim = await app.as('demo-siim');
    assert.ok((await siim('/workspace')).data.tasks.some(task => task.id.startsWith(`TASK-ALERT-${cultureId}`) && task.assignedTo === 'demo-siim'), 'Infection control gets a work item for the alert organism');

    // Save keeps the MICs and interpretations entered so far, like release.
    const blood = await order({ testIds: ['bloodculture'] }), bloodId = `order:${maya}:${blood.id}`;
    await ready(bloodId);
    const draft = { material: 'Blood culture', growth: true, organisms: [{ organismId: 'saur', quantity: 'Scant growth', mic: { oxa: 4 }, sir: { van: 'S' } }] };
    response = await lab(`/lab-results/${encodeURIComponent(bloodId)}/save`, 'POST', { patientId: maya, micro: draft, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200);
    assert.deepEqual(response.data.labResults.find(row => row.id === bloodId).micro.organisms[0].susceptibility, { oxa: { mic: 4, sir: 'R' }, van: { sir: 'S' } });
    // Through the browser form: the saved draft reopens, S/I/R without MIC and one MIC are entered, and the request the form sends is accepted.
    data = (await lab('/workspace', 'GET', undefined, 'laboratory')).data;
    const formItem = { id: bloodId, patientId: maya, orderId: blood.id, status: 'In progress', results: [], specimen: 'Blood culture bottles' };
    const typed = { '[data-micro-mic="0|oxa"]': '', '[data-micro-sir="0|oxa"]': 'R', '[data-micro-sir="0|cli"]': 'R', '[data-micro-sir="0|sxt"]': 'S', '[data-micro-mic="0|van"]': '1', '[data-micro-sir="0|van"]': '', '[data-micro-sir="0|lzd"]': 'S', '[data-micro-sir="0|rif"]': 'S', '[data-micro-sir="0|dox"]': 'S', '#micro-comment': 'Susceptibility complete' };
    const sent = submitLabForm(formItem, { orders: data.orders, labResults: data.labResults }, typed, 'save');
    assert.equal(typeof sent, 'object', sent);
    response = await lab(`/lab-results/${encodeURIComponent(bloodId)}/save`, 'POST', sent, 'laboratory');
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.labResults.find(row => row.id === bloodId).micro.organisms[0].susceptibility, { oxa: { sir: 'R' }, cli: { sir: 'R' }, sxt: { sir: 'S' }, van: { mic: 1, sir: 'S' }, lzd: { sir: 'S' }, rif: { sir: 'S' }, dox: { sir: 'S' } });
    // A fresh form has no organism, amount or growth chosen, and the material follows the ordered specimen.
    assert.match(submitLabForm({ ...formItem, id: 'fresh' }, { orders: data.orders, labResults: [] }, {}, 'release'), /growth or no growth/);
    assert.deepEqual(submitLabForm({ ...formItem, id: 'fresh' }, { orders: data.orders, labResults: [] }, {}, 'save').micro, { material: 'Blood culture', growth: null, organisms: [], comment: '' });
    // The API names what it refuses.
    response = await lab(`/lab-results/${encodeURIComponent(bloodId)}/save`, 'POST', { patientId: maya, micro: { ...draft, organisms: [{ ...draft.organisms[0], mic: { mem: 1 } }] }, expectedVersion: 2 }, 'laboratory');
    assert.match(response.data.error, /Meropenem is not tested for Staphylococcus aureus/);
    // A positive blood culture before identification is released as preliminary and is critical (phoned, escalated, acknowledged).
    response = await lab(`/lab-results/${encodeURIComponent(bloodId)}/release`, 'POST', { patientId: maya, micro: { material: 'Blood culture', growth: true, organisms: [], comment: 'Gram-positive cocci in clusters, identification to follow' }, expectedVersion: 2 }, 'laboratory');
    assert.equal(response.status, 200);
    let bloodRow = response.data.labResults.find(row => row.id === bloodId);
    assert.deepEqual([bloodRow.status, bloodRow.micro.preliminary, bloodRow.critical, Boolean(bloodRow.escalation)], ['Released', true, true, true]);
    assert.equal((await lab(`/lab-results/${encodeURIComponent(bloodId)}/phone`, 'POST', { recipient: 'Andres Mägi', at: bloodRow.releasedAt, readBack: true }, 'laboratory')).status, 200, 'Phoned through like a critical value');
    // The identified organism replaces it through the amendment flow.
    response = await lab(`/lab-results/${encodeURIComponent(bloodId)}/amend`, 'POST', { patientId: maya, micro: { material: 'Blood culture', growth: true, organisms: [{ organismId: 'saur', quantity: 'Scant growth', mic: { oxa: 4, van: 1 } }] }, reason: 'Organism identified', expectedVersion: 3 }, 'laboratory');
    assert.equal(response.status, 200);
    bloodRow = response.data.labResults.find(row => row.id === bloodId);
    assert.deepEqual([bloodRow.status, bloodRow.micro.preliminary, bloodRow.critical, bloodRow.amendments[0].micro.preliminary], ['Released', undefined, true, true], 'The final report is released, not a correction');

    // Quality markers: the haemolysis rule proposes cancelling a potassium order, and laboratory staff cancel it.
    const renal = await order({ panelId: 'renal' }), renalId = `order:${maya}:${renal.id}`;
    await status(renalId, 'Collected', alex, 'clinician');
    await status(renalId, 'Specimen received');
    assert.equal((await alex(`/lab-quality/${encodeURIComponent(renalId)}`, 'POST', { patientId: maya, action: 'import' })).status, 403);
    // A strict demo rule, so the mock analyser's index exceeds it.
    assert.equal((await lab('/io-config/qualityRules', 'POST', { items: [{ marker: 'Haemolysis index', limit: 0, tests: 'potassium', action: 'Cancel and collect a new sample' }], expectedVersion: 0 }, 'laboratory')).status, 200);
    response = await lab(`/lab-quality/${encodeURIComponent(renalId)}`, 'POST', { patientId: maya, action: 'import' }, 'laboratory');
    assert.deepEqual(rowsOf(response.data, 'quality')[0].findings.map(item => item.action), ['Cancel and collect a new sample']);
    response = await lab(`/lab-quality/${encodeURIComponent(renalId)}`, 'POST', { patientId: maya, action: 'cancel', expectedVersion: 1 }, 'laboratory');
    assert.equal(response.status, 200);
    assert.equal(response.data.staffUpdates.find(item => item.id === renalId).status, 'Cancelled');
    assert.equal(response.data.orders.find(item => item.id === renal.id).status, 'cancelled');
    assert.equal((await lab(`/lab-quality/${encodeURIComponent(renalId)}`, 'POST', { patientId: maya, action: 'cancel', expectedVersion: 2 }, 'laboratory')).status, 409, 'A cancelled order stays cancelled');

    // Pathology: accession, grossing, stains with counts, report, archive with storage.
    const biopsy = await order({ testIds: ['histology'] }), biopsyId = `order:${maya}:${biopsy.id}`, route = `/pathology/${encodeURIComponent(biopsyId)}`;
    await status(biopsyId, 'Collected', alex, 'clinician');
    await status(biopsyId, 'Specimen received');
    assert.equal((await lab(route, 'POST', { patientId: maya, action: 'gross', blocks: [{ id: 'A1', pieces: 1 }], expectedVersion: 0 }, 'laboratory')).status, 409, 'Accession first');
    response = await lab(route, 'POST', { patientId: maya, action: 'accession', expectedVersion: 0 }, 'laboratory');
    const accession = rowsOf(response.data, 'pathology')[0];
    assert.match(accession.caseNumber, /^P\d{2}-\d{4}$/);
    assert.equal(accession.caseNumber.slice(1, 3), tallinnDate(accession.log[0].at).slice(2, 4));
    assert.equal((await lab(route, 'POST', { patientId: maya, action: 'gross', blocks: [{ id: 'A1', pieces: 2 }, { id: 'A1', pieces: 1 }], expectedVersion: 1 }, 'laboratory')).status, 400);
    assert.equal((await lab(route, 'POST', { patientId: maya, action: 'gross', blocks: [{ id: 'A1', pieces: 2, stains: [] }, { id: 'A2', pieces: 1, stains: [] }], expectedVersion: 1 }, 'laboratory')).status, 200);
    assert.equal((await lab(route, 'POST', { patientId: maya, action: 'stain', blocks: [{ id: 'A1', pieces: 2, stains: [{ code: 'NOPE', count: 1 }] }], expectedVersion: 2 }, 'laboratory')).status, 400);
    assert.equal((await lab(route, 'POST', { patientId: maya, action: 'stain', blocks: [{ id: 'A1', pieces: 1, stains: [{ code: 'HE', count: 1 }] }, { id: 'A2', pieces: 1, stains: [] }], expectedVersion: 2 }, 'laboratory')).status, 400, 'Staining cannot alter tissue-piece counts');
    response = await lab(route, 'POST', { patientId: maya, action: 'stain', blocks: [{ id: 'A1', pieces: 2, stains: [{ code: 'HE', count: 2 }, { code: 'KI67', count: 1 }] }, { id: 'A2', pieces: 1, stains: [{ code: 'HE', count: 1 }] }], expectedVersion: 2 }, 'laboratory');
    assert.equal(rowsOf(response.data, 'pathology')[0].log.at(-1).slides, 4);
    const stained = rowsOf(response.data, 'pathology')[0];
    assert.equal((await lab(route, 'POST', { patientId: maya, action: 'archive', storage: 'Cabinet 3', expectedVersion: 3 }, 'laboratory')).status, 409, 'Archive after the report');
    const correction = { patientId: maya, action: 'correct-pieces', blockId: 'A1', pieces: 3, reason: 'Recounted the gross specimen.', expectedVersion: 3 };
    const correct = (overrides = {}) => lab(route, 'POST', { ...correction, ...overrides }, 'laboratory');
    assert.equal((await alex(route, 'POST', correction, 'clinician')).status, 403);
    assert.equal((await correct({ expectedVersion: 2 })).status, 409);
    for (const invalid of [{ blockId: 'A3' }, { pieces: 0 }, { pieces: 2 }, { reason: ' ' }, { blocks: stained.blocks }]) {
      assert.equal((await correct(invalid)).status, 400);
    }
    await status(biopsyId, 'In progress');
    const reportRoute = `/lab-results/${encodeURIComponent(biopsyId)}`;
    const macroscopy = { macroscopy: 'Two fragments.' };
    assert.equal((await lab(`${reportRoute}/save`, 'POST', { patientId: maya, report: macroscopy, expectedVersion: 0 }, 'laboratory')).status, 200);
    response = await correct();
    assert.equal(response.status, 200);
    const corrected = rowsOf(response.data, 'pathology')[0];
    assert.deepEqual(response.data.labResults.find(row => row.id === biopsyId).report, macroscopy);
    assert.deepEqual(corrected.blocks, [{ ...stained.blocks[0], pieces: 3 }, stained.blocks[1]]);
    assert.deepEqual(corrected.log.slice(0, -1), stained.log);
    assert.deepEqual(corrected.log.at(-1), {
      status: 'Stained', blockId: 'A1', fromPieces: 2, toPieces: 3, reason: correction.reason,
      by: stained.log.at(-1).by, at: corrected.log.at(-1).at,
    });
    assert.equal(corrected.version, 4);
    const audit = (await alex(`/patients/${maya}/history`)).data.history.find(entry => entry.entityId === corrected.id && entry.action === 'pathology.correct-pieces');
    assert.deepEqual([audit.before.blocks[0].pieces, audit.after.blocks[0].pieces], [2, 3]);
    const report = { specimen: 'Colon biopsy', ...macroscopy, microscopy: 'Adenocarcinoma.', conclusion: 'Adenocarcinoma.' };
    assert.equal((await lab(`${reportRoute}/save`, 'POST', { patientId: maya, report: { ...macroscopy, microscopy: report.microscopy }, expectedVersion: 1 }, 'laboratory')).status, 200);
    assert.equal((await correct({ pieces: 2, expectedVersion: 4 })).status, 409, 'A draft with microscopy locks counts');
    assert.equal((await lab(`${reportRoute}/release`, 'POST', { patientId: maya, report, expectedVersion: 2 }, 'laboratory')).status, 200);
    assert.equal((await correct({ pieces: 2, expectedVersion: 4 })).status, 409, 'The signed report locks counts');
    response = await lab(route, 'POST', { patientId: maya, action: 'archive', storage: 'Block archive · cabinet 3', expectedVersion: 4 }, 'laboratory');
    const archived = rowsOf(response.data, 'pathology')[0];
    assert.deepEqual([archived.status, archived.storage, archived.log.map(item => item.status)], ['Archived', 'Block archive · cabinet 3', ['Accessioned', 'Grossed', 'Stained', 'Stained', 'Archived']]);
  } finally { await app.close(); }
});
test('chemotherapy dose calculations preserve fixed folinate, renal review and starting-dose reductions', () => {
  assert.equal(bodySurface(180, 80), 2);
  assert.throws(() => bodySurface(0, 80));
  const course = { id: 'C1', patientId: leo, protocolId: 'FOLFOX', bsa: 2, cycles: [{ number: 1, date: '2026-12-04', status: 'Given', dosePlan: [] }, { number: 2, date: '2026-12-18', status: 'Planned' }, { number: 3, date: '2027-01-01', status: 'Planned' }] };
  const doses = chemotherapyDoses(course, 2, 80);
  assert.deepEqual(doses.map(item => item.dose), [135, 50, 640, 3840], 'FOLFOX doses are banded: oxaliplatin to 5 mg, fluorouracil to 10 mg');
  assert.equal(chemotherapyCheck({ neutrophils: 2, platelets: 200, egfr: 30, toxicity: 'Reviewed' }).eligible, false);
  assert.equal(chemotherapyCheck({ neutrophils: 2, platelets: 200, egfr: 30, toxicity: 'Reviewed', riskReview: 'Increased risk reviewed; proceed' }).eligible, true);
  assert.equal(chemotherapyCheck({ neutrophils: 0.9, platelets: 200, egfr: 90, toxicity: 'Reviewed' }).eligible, false);
  const revised = reviseCycles(course, 2, '2026-12-25', 80, 'Toxicity');
  assert.deepEqual(revised.map(item => item.date), ['2026-12-04', '2026-12-25', '2027-01-08']);
  assert.equal(revised[0], course.cycles[0]);
  assert.equal(revised[1].dosePlan[0].dose, 135);
  const again = reviseCycles({ ...course, cycles: revised }, 2, '2027-01-01', 80, 'Recovery');
  assert.equal(again[1].dosePlan[0].dose, 135, '80% always uses the starting dose, never compounds the reduction');
  const ac = { ...course, protocolId: 'AC', cycles: [{ number: 1, status: 'Given', dosePlan: chemotherapyDoses({ ...course, protocolId: 'AC' }, 1) }] };
  assert.equal(oncologySummary([{ ...ac, type: 'course' }], leo, '2026-12-04T10:00:00Z').anthracyclineMgM2, 60);
  const epi = { type: 'course', patientId: leo, cycles: [{ number: 1, status: 'Given', dosePlan: [{ id: 'epirubicin', label: 'Epirubicin', dose: 180, mgM2: 90 }] }] }, earlier = { type: 'anthracycline', patientId: leo, drug: 'doxorubicin', mgM2: 240, source: 'Other hospital', date: '2019' };
  assert.equal(oncologySummary([{ ...ac, type: 'course' }, epi, earlier], leo, '2026-12-04T10:00:00Z').anthracyclineMgM2, 345, 'Doxorubicin 60 + epirubicin 90 × 0.5 + earlier 240');
});

test('a reaction pauses the product until a doctor continues it; the review takes the latest laboratory values', () => {
  const cycle = { administrations: [{ drugId: 'ox', action: 'start' }, { drugId: 'ox', action: 'reaction' }] };
  assert.ok(infusionPaused(cycle, 'ox'));
  assert.ok(!infusionPaused({ administrations: [...cycle.administrations, { drugId: 'ox', action: 'continue' }] }, 'ox'));
  const labs = latestCycleLabs({ observations: [{ testId: 'neut', value: 1.2, time: '2026-12-01T08:00:00Z' }, { testId: 'neut', value: 2.4, time: '2026-12-03T08:00:00Z' }, { testId: 'egfr', value: 71, time: '2026-12-02T08:00:00Z' }] });
  assert.deepEqual([labs.neutrophils.value, labs.platelets, labs.egfr.value], [2.4, null, 71]);
});

test('starting a product needs a current review and pharmacy approval; an expired one says so', () => {
  const cycle = { precheck: { eligible: true, at: '2026-12-04T09:00:00Z' }, pharmacy: { at: '2026-12-04T09:30:00Z' } };
  assert.equal(startBlock(cycle, '2026-12-05T08:00:00Z'), '');
  assert.match(startBlock(cycle, '2026-12-05T10:00:00Z'), /expired/);
  assert.match(startBlock({ ...cycle, pharmacy: null }, '2026-12-04T10:00:00Z'), /are required/);
  assert.deepEqual(parseSupportive('Ondansetron 8 mg Oral Every 8 hours as needed; Mouthwash as needed'), [{ name: 'Ondansetron', dose: '8 mg', route: 'Oral', frequency: 'Every 8 hours as needed' }, { text: 'Mouthwash as needed' }]);
});

test('a scheme from the catalogue doses per m², per kg, fixed and carboplatin by target AUC, rounded to its band', () => {
  const course = { id: 'C2', bsa: 2, weightKg: 80, egfr: 79, regimen: 'Pemetrexed 500 mg/m² d1 IV infusion round 25; Carboplatin 5 AUC d1 IV infusion round 10; Mesna 20 mg/kg d1 IV bolus; Prednisolone 100 mg d1-5 Oral', cycles: [] };
  assert.deepEqual(chemotherapyDoses(course, 1).map(item => [item.id, item.dose, item.days]), [['pemetrexed', 1000, '1'], ['carboplatin', 520, '1'], ['mesna', 1600, '1'], ['prednisolone', 100, '1-5']]);
  assert.equal(chemotherapyDoses(course, 1, 100, 140)[1].dose, 750, 'GFR is capped at 125 mL/min');
  assert.deepEqual(chemotherapyDoses(course, 1, 80).map(item => item.dose), [800, 420, 1280, 100], 'Fixed doses are not reduced');
  assert.throws(() => chemotherapyDoses({ ...course, egfr: null }, 1), /eGFR/);
});

test('a course continues at its next cycle, is held and resumed, and a postponement names its date', async () => {
  const protocols = [{ id: 'P', label: 'Demo', drugs: 'x', interval: 14, cycles: 12 }];
  assert.deepEqual(draftCourse({ protocolId: 'P', start: '2027-01-04', firstCycle: 7 }, protocols, '2027-01-01T08:00:00Z').cycles.map(cycle => cycle.number), [7, 8, 9, 10, 11, 12]);
  assert.throws(() => draftCourse({ protocolId: 'P', start: '2027-01-04', firstCycle: 13 }, protocols, '2027-01-01T08:00:00Z'), /first cycle/);
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jamie = await app.as('demo-jaana');
    const course = rowsOf((await alex('/oncology/courses', 'POST', { patientId: maya, protocolId: 'FOLFOX', start: '2026-12-07', cycles: 12, firstCycle: 7, heightCm: 170, weightKg: 70 })).data, 'course').find(row => row.patientId === maya);
    assert.deepEqual([course.cycles[0].number, course.cycles.length, course.cycles[0].dosePlan.length > 0], [7, 6, true]);
    assert.equal((await alex(`/oncology/courses/${course.id}/cycle`, 'POST', { number: 7, status: 'Delayed', reason: 'x', expectedVersion: 1 })).status, 400, 'A postponement asks for the new date');
    assert.equal((await jamie(`/oncology/courses/${course.id}/cycle`, 'POST', { number: 7, holdCourse: true, reason: 'Neutropenic fever', expectedVersion: 1 })).status, 403, 'Holding is the doctor’s decision');
    const held = rowsOf((await alex(`/oncology/courses/${course.id}/cycle`, 'POST', { number: 7, holdCourse: true, reason: 'Neutropenic fever', expectedVersion: 1 })).data, 'course').find(row => row.id === course.id);
    assert.deepEqual([held.status, held.hold.reason], ['On hold', 'Neutropenic fever']);
    assert.equal((await alex(`/oncology/courses/${course.id}/precheck`, 'POST', { number: 7, neutrophils: 2, platelets: 200, egfr: 90, toxicity: 'None', expectedVersion: held.version })).status, 409, 'No review while held');
    const resumed = rowsOf((await alex(`/oncology/courses/${course.id}/cycle`, 'POST', { number: 7, holdCourse: false, expectedVersion: held.version })).data, 'course').find(row => row.id === course.id);
    assert.deepEqual([resumed.status, resumed.hold, resumed.holds.length], ['Planned', null, 1]);
  } finally { await app.close(); }
});

test('influenza work-up: a positive PCR tasks the infection control nurse, who registers isolation and room contacts hospital-wide; a ward blood gas is recorded once at the bedside', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli'), signe = await app.as('demo-infection-nurse');
    const ok = async (request, ...args) => { const response = await request(...args); assert.equal(response.status, 200, JSON.stringify(response.data).slice(0, 300)); return response.data; };
    const order = (await ok(doctor, '/orders', 'POST', { patientId: maya, testIds: ['flupcr'], timing: 'now', priority: 'urgent' })).orders.at(-1);
    const id = `order:${maya}:${order.id}`, release = `/lab-results/${encodeURIComponent(id)}/release`;
    assert.equal(order.specimen, 'Nasopharyngeal swab');
    await ok(doctor, '/staff', 'POST', { patientId: maya, role: 'laboratory', id, status: 'Collected' });
    for (const status of ['Specimen received', 'In progress']) await ok(lab, '/staff', 'POST', { patientId: maya, role: 'laboratory', id, status }, 'laboratory');
    assert.equal((await doctor(release, 'POST', { patientId: maya, qualitative: { flupcr: 'Positive' }, expectedVersion: 0 })).status, 403, 'Only the laboratory releases');
    assert.equal((await lab(release, 'POST', { patientId: maya, qualitative: { flupcr: 'Influenza A' }, expectedVersion: 0 }, 'laboratory')).status, 400);
    await ok(lab, release, 'POST', { patientId: maya, qualitative: { flupcr: 'Positive', flubpcr: 'Negative' }, expectedVersion: 0 }, 'laboratory');
    const data = await ok(signe, '/workspace');
    assert.deepEqual(io(data).detections.map(row => row.id), [id]);
    assert.ok(data.tasks.some(task => task.assignedTo === 'demo-infection-nurse' && task.patientId === maya && task.label.startsWith('Alert organism')));
    const entry = { patientId: maya, agentId: 'influenza', kind: 'Infection', isolation: 'Contact and droplet', from: getDemoNow(), sourceResultId: id };
    assert.equal((await signe('/infection/register', 'POST', { ...entry, isolation: 'Droplet and airborne' })).status, 400);
    assert.ok(io(await ok(signe, '/infection/register', 'POST', entry)).rows.some(row => row.patientId === maya && row.isolation === 'Contact and droplet'));
    const contact = { patientId: leo, agentId: 'influenza', kind: 'Exposed contact', isolation: 'Droplet', from: getDemoNow(), note: 'Room contact' };
    assert.equal((await (await app.as('demo-kai'))('/infection/register', 'POST', contact)).status, 403, 'A student registers no contact');
    assert.equal(io(await ok(signe, '/infection/register', 'POST', contact)).rows.find(row => row.patientId === leo && row.agentId === 'influenza').kind, 'Exposed contact');
    assert.equal((await signe('/patients/DEMO-2201/history')).status, 200, 'The infection control nurse reads another ward’s inpatients');

    const gas = { patientId: maya, testIds: ['ph', 'pco2', 'po2', 'hco3', 'lactate'], material: 'Arterial blood', timing: 'now', priority: 'urgent' };
    assert.equal((await doctor('/orders', 'POST', { ...gas, testIds: ['crp'], pointOfCare: true })).status, 400, 'Only ward analyser tests are bedside tests');
    const poc = (await ok(doctor, '/orders', 'POST', { ...gas, pointOfCare: true })).orders.at(-1);
    const labGas = (await ok(doctor, '/orders', 'POST', { ...gas, timing: 'tomorrow' })).orders.at(-1);
    const values = { ph: 7.33, pco2: 7.1, po2: 7.4, hco3: 28 };
    const bedside = (user, item, body = {}, role) => user(`/lab-results/${encodeURIComponent(`order:${maya}:${item.id}`)}/poc`, 'POST', { patientId: maya, wristband: maya, values, ...body }, role);
    assert.equal((await bedside(lab, poc, {}, 'laboratory')).status, 403);
    assert.equal((await bedside(nurse, labGas)).status, 400, 'A laboratory blood gas is not a bedside test');
    assert.equal((await bedside(nurse, poc, { wristband: leo })).status, 409, 'The wristband must match');
    const result = (await ok(bedside, nurse, poc)).labResults.find(row => row.id === `order:${maya}:${poc.id}`);
    assert.deepEqual([result.status, result.values, result.pointOfCare.by], ['Released', values, 'Jaana Ilves']);
    assert.equal((await bedside(nurse, poc)).status, 409, 'Recorded once');
  } finally { await app.close(); }
});

test('influenza rules: room contacts, cohort beds, blood gas critical limits, and oseltamivir and prothrombin complex dosing', () => {
  const person = (id, location) => ({ patient: { id, name: id, location }, encounters: [] });
  const records = [
    person('INDEX', { setting: 'Inpatient', ward: 'Ward 4B', bed: '17-1' }), person('ROOMMATE', { setting: 'Inpatient', ward: 'Ward 4B', bed: '17-2' }),
    person('OTHER-ROOM', { setting: 'Inpatient', ward: 'Ward 4B', bed: '18-1' }), person('OTHER-WARD', { setting: 'Inpatient', ward: 'Ward 4A', bed: '17-2' }),
    person('ED-INDEX', { setting: 'Emergency', bay: 'M3' }), person('ED-NEXT', { setting: 'Emergency', bay: 'M2' }), person('ED-ISO-1', { setting: 'Emergency', bay: 'I1' }), person('ED-ISO-2', { setting: 'Emergency', bay: 'I2' }),
  ];
  assert.deepEqual(['INDEX', 'ED-INDEX', 'ED-ISO-1'].map(id => roomContacts(id, records).map(item => item.patient.id)), [['ROOMMATE'], ['ED-NEXT'], []]);
  const rows = ['P1', 'P2'].map(patientId => ({ id: 'INF-' + patientId, type: 'infection', patientId, agentId: 'influenza', kind: 'Infection', isolation: 'Droplet', status: 'Active', from: '2026-01-01T00:00:00Z', to: null }));
  const beds = [{ number: '19-1', patient: { id: 'P2' } }, { number: '19-2' }, { number: '20-1', patient: { id: 'P4' } }, { number: '20-2' }];
  assert.deepEqual([cohortAgent('P1', '19-2', beds, rows), cohortAgent('P1', '20-2', beds, rows), cohortAgent('P5', '19-2', beds, rows)], ['Influenza', '', '']);
  assert.deepEqual([criticalFlag('pco2', 8.4), criticalFlag('pco2', 7.1), criticalFlag('po2', 5.5), criticalFlag('po2', 7.4)], ['high', '', 'low', '']);

  const base = patientRecords.find(record => record.patient.id === maya);
  const record = (patient, observations = []) => ({ ...base, patient: { ...base.patient, allergies: [], allergyDetails: [], location: { setting: 'Inpatient' }, ...patient }, observations, medications: [], doseRecords: [], homeMedications: [], infusionEvents: [], vitals: [], specialties: [] });
  const egfr = value => record({ age: 84, sex: 'Female', weightKg: 62 }, [{ id: 'egfr-now', testId: 'egfr', value, time: getDemoNow() }]);
  const renal = (dose, value) => decisionSupport({ drugId: 'oseltamivir', route: 'Oral', dose, frequency: 'Twice daily' }, egfr(value)).find(alert => alert.kind === 'renal');
  assert.deepEqual(renal('75 mg', 38)?.suggestion, { dose: '30 mg', frequency: 'Twice daily' });
  assert.equal(renal('30 mg', 38), undefined, 'The reduced dose needs no alert');
  assert.equal(renal('75 mg', 75), undefined);
  const patient = record({ age: 84, sex: 'Female', weightKg: 62 }), pcc = body => draftPrescription({ drugId: 'pcc', route: 'IV', frequency: 'Once', ...body }, patient);
  assert.deepEqual((({ dose, dosingWeightKg }) => [dose, dosingWeightKg])(pcc({ dosePerKg: 25, indication: 'Anticoagulant reversal' })), ['1550 IU', 62]);
  assert.throws(() => pcc({ dosePerKg: 80 }), /IU\/kg is outside/);
  assert.throws(() => draftPrescription({ drugId: 'pcc', route: 'IV', dosePerKg: 25, frequency: 'Once' }, record({ weightKg: null })), /Record a weight/);
  assert.throws(() => pcc({ dose: '9000 IU' }), /listed dose/);
});

test('an exposed contact without isolation does not trigger a carrier screening or single room instruction', () => {
  const carrier = { kind: 'Carrier', isolation: 'Contact', patientId: 'DEMO-A' }, stay = { start: '2027-04-05T05:00Z' };
  const culture = { patientId: carrier.patientId, time: '2027-04-05T06:00Z', micro: { material: 'Screening swab' } };
  assert.equal(carrierScreeningDue({ ...carrier, kind: 'Exposed contact', isolation: 'None' }, stay, []), false);
  assert.equal(carrierScreeningDue({ ...carrier, kind: 'Exposed contact' }, stay, []), false);
  assert.equal(carrierScreeningDue({ ...carrier, isolation: 'None' }, stay, []), false);
  assert.equal(carrierScreeningDue(carrier, stay, [{ ...culture, patientId: 'DEMO-B' }]), true);
  assert.equal(carrierScreeningDue(carrier, stay, [{ ...culture, time: '2027-04-04T06:00Z' }]), true);
  assert.equal(carrierScreeningDue(carrier, stay, [culture]), false);
});
