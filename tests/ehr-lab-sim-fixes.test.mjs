// Laboratory, radiology and diagnostic-result fixes from the hip-fracture simulation (critical imaging, ECG, actual times, group and screen).
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mayAcknowledge, draftResult, notifiable, actualTime, egfrFrom, susceptibilityAllergy, criticalFlag } from '../ehr/lab-results.js';
import { draftMicro } from '../ehr/infection-oncology.js';
import { demoNow, draftOrderSeries } from '../ehr/model.js';
import { orderCatalogue, searchCatalogue, defaultOrderConfig } from '../ehr/orders.js';
import { findImagingStudies } from '../ehr/radiology.js';
import { orderLifecycle } from '../ehr/order-context.js';

const maya = 'DEMO-2048';
const minutesAgo = minutes => new Date(Date.parse(demoNow) - minutes * 60000).toISOString();

test('a doctor of the patient\'s ward may acknowledge a critical result, not an ordinary one', () => {
  const context = { teams: [], assignments: [], records: [{ patient: { id: 'P1', location: { ward: 'Ward 4B' } } }] };
  const wardDoctor = { id: 'demo-x', role: 'doctor', wardId: '4b', wardAssigned: true }, otherWard = { ...wardDoctor, wardId: '3a' };
  assert.equal(mayAcknowledge(wardDoctor, 'P1', context, { patientId: 'P1', critical: true }), true, 'critical imaging report');
  assert.equal(mayAcknowledge(wardDoctor, 'P1', context, { patientId: 'P1', values: { potassium: 6.9 } }), true, 'critical laboratory value');
  assert.equal(mayAcknowledge(wardDoctor, 'P1', context, { patientId: 'P1', critical: false }), false);
  assert.equal(mayAcknowledge(otherWard, 'P1', context, { patientId: 'P1', critical: true }), false);
  assert.equal(mayAcknowledge({ ...wardDoctor, role: 'nurse' }, 'P1', context, { patientId: 'P1', critical: true }), false);
  assert.equal(mayAcknowledge({ ...wardDoctor, wardAssigned: false }, 'P1', context, { patientId: 'P1', critical: true }), false, 'the organisation default ward is not an assignment');
});

test('group and screen, haematocrit fractions, abnormal notification and actual times', () => {
  assert.deepEqual(draftResult(['groupscreen'], { groupScreen: { bloodGroup: 'A+', antibodyScreen: 'Negative' } }, true), { groupScreen: { bloodGroup: 'A+', antibodyScreen: 'Negative' } });
  assert.throws(() => draftResult(['groupscreen'], { groupScreen: { bloodGroup: 'A+' } }, true), /blood group and the antibody screen/);
  assert.throws(() => draftResult(['groupscreen'], { groupScreen: { bloodGroup: 'Unknown', antibodyScreen: 'Negative' } }, true));
  assert.deepEqual(draftResult(['hct', 'hb'], { values: { hct: 0.28, hb: 95 } }).values, { hct: 28, hb: 95 });
  assert.equal(notifiable({ values: { sodium: 133 } }), true, 'low but not critical');
  assert.equal(notifiable({ values: { sodium: 140 } }), false);
  assert.equal(notifiable({ groupScreen: { antibodyScreen: 'Positive' } }), true);
  assert.equal(actualTime(minutesAgo(30), demoNow), minutesAgo(30));
  assert.throws(() => actualTime(minutesAgo(-30), demoNow), /not in the future/);
  assert.throws(() => actualTime(minutesAgo(25 * 60), demoNow), /late-entry reason/);
  assert.equal(actualTime(minutesAgo(10 * 24 * 60), demoNow, null, 'Outpatient sample received late'), minutesAgo(10 * 24 * 60), 'LW1: late entry with a reason');
  assert.throws(() => actualTime(minutesAgo(31 * 24 * 60), demoNow, null, 'late'), /30 days/);
  assert.throws(() => actualTime(minutesAgo(30), demoNow, minutesAgo(10)), 'not before the previous step');
});

test('repeat collections before meals and at night, and catalogue search by other names', () => {
  const series = draftOrderSeries({ testIds: ['pocglucose'], timing: 'now', priority: 'routine', repeat: { every: 'meals', count: 6 } }, maya);
  assert.deepEqual(series.map(item => new Date(item.scheduledAt).toLocaleString('sv-SE', { timeZone: 'Europe/Tallinn' }).slice(5, 16).replace(' ', 'T')), ['12-04T11:30', '12-04T17:30', '12-04T21:30', '12-05T07:30', '12-05T11:30', '12-05T17:30']);
  assert.equal(draftOrderSeries({ testIds: ['pocglucose'], timing: 'now', priority: 'routine', repeat: { every: 'meals', count: 28 } }, maya).length, 28);
  assert.throws(() => draftOrderSeries({ testIds: ['hb'], timing: 'now', priority: 'routine', repeat: { every: 24, count: 15 } }, maya));
  const entries = orderCatalogue(defaultOrderConfig);
  for (const query of ['EKG', '12-lead', 'electrocardiogram']) assert.ok(searchCatalogue(entries, query).some(entry => entry.label === 'ECG'), query);
  assert.ok(searchCatalogue(entries, 'pelvis x-ray').some(entry => entry.label === 'Radiograph'));
  assert.ok(searchCatalogue(entries, 'group & screen').some(entry => entry.id === 'lab:test:groupscreen'));
  assert.ok(findImagingStudies(defaultOrderConfig, 'x-ray pelvis').some(item => item.label === 'Radiograph'));
});

test('lab steps keep their actual times, results start on a received specimen and abnormal results can be phoned', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    const order = (await doctor('/orders', 'POST', { patientId: maya, panelId: 'renal', timing: 'now', priority: 'routine' })).data.orders.at(-1);
    const id = `order:${maya}:${order.id}`, route = `/lab-results/${encodeURIComponent(id)}`;
    const step = (caller, status, at, role = 'laboratory') => caller('/staff', 'POST', { id, patientId: maya, role: 'laboratory', status, ...(at ? { at } : {}) }, role);
    assert.equal((await step(doctor, 'Collected', minutesAgo(-5), 'clinician')).status, 400, 'not in the future');
    assert.equal((await step(doctor, 'Collected', minutesAgo(25), 'clinician')).status, 200);
    assert.equal((await step(lab, 'Specimen received', minutesAgo(30))).status, 400, 'not before collection');
    let response = await step(lab, 'Specimen received', minutesAgo(10));
    assert.equal(response.status, 200);
    const update = response.data.staffUpdates.find(item => item.id === id);
    assert.deepEqual([update.collectedAt, update.receivedAt], [minutesAgo(25), minutesAgo(10)]);
    const values = { sodium: 133, potassium: 4.2, creatinine: 80, urea: 6, egfr: 70 };
    assert.equal((await lab(`${route}/save`, 'POST', { patientId: maya, values, expectedVersion: 0, at: minutesAgo(15) }, 'laboratory')).status, 400, 'SIM13 0L1: analysis not before receipt');
    response = await lab(`${route}/save`, 'POST', { patientId: maya, values, expectedVersion: 0, at: minutesAgo(5) }, 'laboratory');
    assert.equal(response.status, 200, 'results can be entered on a received specimen');
    assert.deepEqual((({ status, at }) => [status, at])(response.data.staffUpdates.find(item => item.id === id)), ['In progress', minutesAgo(5)], 'SIM13 0L1: the typed analysis time is the In progress time');
    response = await lab(`${route}/release`, 'POST', { patientId: maya, values, expectedVersion: 1 }, 'laboratory');
    const row = response.data.labResults.find(item => item.id === id);
    assert.deepEqual([row.status, row.collectedAt, row.receivedAt], ['Released', minutesAgo(25), minutesAgo(10)]);
    response = await lab(`${route}/phone`, 'POST', { recipient: 'Ward 4B doctor', at: demoNow, readBack: true }, 'laboratory');
    assert.equal(response.status, 200, 'an abnormal, non-critical result can be phoned');
    // SIM13 0L2: the order lifecycle lists the documented call as a notification.
    const phoned = response.data.labResults.find(item => item.id === id);
    assert.deepEqual(orderLifecycle('laboratory', order, { result: phoned }).notifications, [{ status: 'Phoned', channel: 'Phone', event: 'Read-back confirmed', to: 'Ward 4B doctor', at: new Date(demoNow).toISOString() }]);

    // Group and screen is ordered on its own and released as a chosen blood group and antibody screen.
    const gs = (await doctor('/orders', 'POST', { patientId: maya, testIds: ['groupscreen'], timing: 'now', priority: 'urgent' })).data.orders.at(-1);
    const gsId = `order:${maya}:${gs.id}`;
    assert.equal((await doctor('/staff', 'POST', { id: gsId, patientId: maya, role: 'laboratory', status: 'Collected' })).status, 200);
    assert.equal((await lab('/staff', 'POST', { id: gsId, patientId: maya, role: 'laboratory', status: 'Specimen received' }, 'laboratory')).status, 200);
    const gsRoute = `/lab-results/${encodeURIComponent(gsId)}/release`;
    assert.equal((await lab(gsRoute, 'POST', { patientId: maya, groupScreen: { bloodGroup: 'O+' }, expectedVersion: 0 }, 'laboratory')).status, 400);
    response = await lab(gsRoute, 'POST', { patientId: maya, groupScreen: { bloodGroup: 'O+', antibodyScreen: 'Negative' }, expectedVersion: 0 }, 'laboratory');
    assert.deepEqual(response.data.labResults.find(item => item.id === gsId).groupScreen, { bloodGroup: 'O+', antibodyScreen: 'Negative' });
  } finally { await app.close(); }
});

test('a critical imaging report written on a running examination marks it performed and the ward doctor acknowledges it', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), radiologist = await app.as('demo-indrek'), ward = await app.as('demo-siim'), ed = await app.as('demo-mari');
    let response = await doctor('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', modality: 'xr', region: 'pelvis', contrast: false, priority: 'Urgent', question: 'Fall, left hip pain. Fracture?', scheduledAt: '2026-12-04T12:00:00+02:00' });
    assert.equal(response.status, 200);
    const order = response.data.imagingOrders.at(-1), id = `event:${maya}:imaging-${order.id}`, route = `/imaging-reports/${encodeURIComponent(id)}`;
    assert.equal((await radiologist('/staff', 'POST', { id, patientId: maya, role: 'radiology', status: 'In progress' }, 'radiology')).status, 200);
    const draft = { patientId: maya, report: { findings: 'Displaced left femoral neck fracture.', impression: 'Left femoral neck fracture.' }, critical: true, expectedVersion: 0 };
    assert.equal((await radiologist(`${route}/sign`, 'POST', { ...draft, performedAt: minutesAgo(-5) }, 'radiology')).status, 400);
    response = await radiologist(`${route}/sign`, 'POST', { ...draft, performedAt: minutesAgo(20) }, 'radiology');
    assert.equal(response.status, 200);
    const report = response.data.imagingReports.find(item => item.id === id);
    assert.equal(report.time, minutesAgo(20), 'the actual acquisition time');
    assert.deepEqual(response.data.staffUpdates.find(item => item.id === id).history.map(item => item.status), ['In progress', 'Performed', 'Released']);
    assert.equal((await ed('/acknowledgements', 'POST', { sourceType: 'imaging', sourceId: id })).status, 403);
    // SIM13 4L6: a doctor with chart access acknowledges a critical finding on behalf of the care team.
    response = await ward('/acknowledgements', 'POST', { sourceType: 'imaging', sourceId: id, expectedVersion: report.version });
    assert.equal(response.status, 200, 'a doctor of the patient\'s ward acknowledges the critical finding');
  } finally { await app.close(); }
});

test('a nurse records a 12-lead ECG at once, and the chart event shows it', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const ecgService = (await doctor('/workspace')).data.orderConfig.services.find(item => item.label === 'ECG');
    let response = await doctor('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: ecgService.id, priority: 'Urgent', plannedAt: null });
    assert.equal(response.status, 200);
    const order = response.data.serviceOrders.at(-1);
    const ecg = { performedAt: minutesAgo(15), rhythm: 'Atrial fibrillation', rate: 112, interpretation: 'AF with rapid ventricular response, no acute ST changes.' };
    assert.equal((await nurse(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 1, ecg: { ...ecg, rhythm: 'Torsades' } })).status, 400);
    response = await nurse(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 1, ecg });
    assert.equal(response.status, 200, 'untimed and not yet accepted');
    const done = response.data.serviceOrders.find(item => item.id === order.id);
    assert.deepEqual([done.status, done.doneAt, done.ecg.rate, done.ecg.by], ['Done', minutesAgo(15), 112, 'Jaana Ilves']);
    const event = response.data.records.find(record => record.patient.id === maya).events.find(item => item.serviceOrderId === order.id);
    assert.deepEqual([event.status, event.detail, event.result], ['Done', 'Atrial fibrillation · 112/min · Jaana Ilves', ecg.interpretation]);
    // SIM13 1N15: a nurse starts an ECG herself, but no other service.
    const other = (await doctor('/workspace')).data.orderConfig.services.find(item => item.label !== 'ECG');
    assert.equal((await nurse('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: other.id, priority: 'Urgent', plannedAt: null })).status, 403);
    response = await nurse('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: ecgService.id, priority: 'Urgent', plannedAt: null });
    assert.equal(response.status, 200);
    assert.equal(response.data.serviceOrders.at(-1).status, 'Requested');
  } finally { await app.close(); }
});

test('sim11 lab rules: eGFR from creatinine, Gram stain and C. difficile results, allergy cue, critical INR', () => {
  const maya = { sex: 'Female', dob: '1968-04-17' };
  assert.equal(egfrFrom(80, { sex: 'Male', age: 60 }), 97, 'CKD-EPI 2021');
  assert.equal(egfrFrom(80, { sex: 'Unknown', age: 60 }), null);
  assert.equal(draftResult(['creatinine', 'egfr'], { values: { creatinine: 600 } }, true, maya).values.egfr, egfrFrom(600, maya), 'a blank eGFR is calculated');
  assert.equal(draftResult(['creatinine', 'egfr'], { values: { creatinine: 600, egfr: 9 } }, true, maya).values.egfr, 9, 'a typed eGFR stays');
  assert.equal(draftResult(['creatinine', 'egfr'], { values: { creatinine: 600 } }, true).values.egfr, undefined, 'without the patient nothing is calculated');
  const gram = draftMicro({ micro: { material: 'Peritoneal dialysis effluent', growth: true, organisms: [], gram: 'Gram-positive cocci in clusters' } }, true).micro;
  assert.deepEqual([gram.preliminary, gram.gram], [true, 'Gram-positive cocci in clusters'], 'a Gram stain alone is a releasable preliminary report');
  assert.throws(() => draftMicro({ micro: { material: 'Stool', growth: true, organisms: [], gram: 'Purple' } }));
  const cdiff = draftMicro({ micro: { material: 'Stool', growth: true, organisms: [], cdiff: { gdh: 'Positive', toxin: 'Positive', pcr: '' } } }, true).micro;
  assert.deepEqual([cdiff.cdiff, cdiff.organisms.map(item => item.organismId)], [{ gdh: 'Positive', toxin: 'Positive' }, ['cdif']], 'a positive toxin lists C. difficile');
  assert.throws(() => draftMicro({ micro: { material: 'Stool', growth: true, organisms: [], cdiff: { toxin: 'Maybe' } } }), /positive or negative/);
  assert.match(susceptibilityAllergy('sxt', { allergies: ['Co-trimoxazole · Stevens-Johnson syndrome (severe)'] }), /Co-trimoxazole/);
  assert.equal(susceptibilityAllergy('van', { allergies: ['Co-trimoxazole · rash'] }), null);
  assert.equal(criticalFlag('inr', 4.8), 'high');
});

test('sim11 lab workflow: late entry with a reason, named collector, culture site, phone before release, final after preliminary, bulk acknowledgement, culture on the same sample', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli');
    const place = async body => (await doctor('/orders', 'POST', { patientId: maya, timing: 'now', priority: 'routine', ...body })).data.orders.at(-1);
    const step = (id, body, caller = lab, role = 'laboratory') => caller('/staff', 'POST', { id, patientId: maya, role: 'laboratory', ...body }, role);
    // Late entry (LW1) and a collector named by the laboratory (M6/L4).
    const renal = await place({ panelId: 'renal' }), renalId = `order:${maya}:${renal.id}`;
    assert.equal((await step(renalId, { status: 'Specimen received', at: minutesAgo(3 * 24 * 60) })).status, 400, 'more than 24 h back needs a reason');
    let response = await step(renalId, { status: 'Specimen received', at: minutesAgo(3 * 24 * 60), lateReason: 'Outpatient sample logged late', collectedBy: 'Clinic nurse Mari' });
    assert.equal(response.status, 200, response.data.error);
    let update = response.data.staffUpdates.find(item => item.id === renalId);
    assert.deepEqual([update.collectedBy, update.lateReason, update.collectedAt], ['Clinic nurse Mari', 'Outpatient sample logged late', undefined]);
    // eGFR calculated at release; not-done marks persist on save (LQ4, LQ5).
    response = await lab(`/lab-results/${encodeURIComponent(renalId)}/save`, 'POST', { patientId: maya, values: { sodium: 140 }, notDone: ['urea'], expectedVersion: 0 }, 'laboratory');
    assert.deepEqual(response.data.labResults.find(item => item.id === renalId).notDone, ['urea']);
    response = await lab(`/lab-results/${encodeURIComponent(renalId)}/release`, 'POST', { patientId: maya, values: { sodium: 140, potassium: 4, creatinine: 300 }, notDone: ['urea'], expectedVersion: 1 }, 'laboratory');
    assert.equal(response.status, 200, response.data.error);
    assert.ok(response.data.labResults.find(item => item.id === renalId).values.egfr > 0);
    // A blood culture: the nurse records the site; a positive bottle is phoned before release, then the final report needs no reason (E14, M3, L14).
    const blood = await place({ testIds: ['bloodculture'], sets: 2 }), bloodId = `order:${maya}:${blood.id}`;
    assert.equal(blood.specimen, 'Blood culture bottles · 2 sets');
    assert.equal((await step(bloodId, { status: 'Collected', site: 'Left antecubital vein' }, doctor, 'clinician')).status, 200);
    response = await step(bloodId, { status: 'Specimen received' });
    assert.equal(response.data.staffUpdates.find(item => item.id === bloodId).collectionSite, 'Left antecubital vein');
    const route = `/lab-results/${encodeURIComponent(bloodId)}`;
    assert.equal((await lab(`${route}/save`, 'POST', { patientId: maya, micro: { material: 'Blood culture', growth: true, organisms: [], gram: 'Gram-positive cocci in clusters' }, expectedVersion: 0 }, 'laboratory')).status, 200);
    assert.equal((await lab(`${route}/phone`, 'POST', { recipient: 'Dr Mägi', at: minutesAgo(-10), readBack: true }, 'laboratory')).data.error, 'The phone notification time cannot be in the future.');
    assert.equal((await lab(`${route}/phone`, 'POST', { recipient: 'Dr Mägi', at: demoNow, readBack: true }, 'laboratory')).status, 200, 'a critical finding is phoned before release');
    assert.equal((await lab(`${route}/release`, 'POST', { patientId: maya, micro: { material: 'Blood culture', growth: true, organisms: [], gram: 'Gram-positive cocci in clusters' }, expectedVersion: 1 }, 'laboratory')).status, 200);
    response = await lab(`${route}/amend`, 'POST', { patientId: maya, micro: { material: 'Blood culture', growth: true, organisms: [{ organismId: 'saur', mic: { oxa: 0.5 } }] }, reason: '', expectedVersion: 2 }, 'laboratory');
    assert.equal(response.status, 200, response.data.error);
    const final = response.data.labResults.find(item => item.id === bloodId);
    assert.deepEqual([final.micro.preliminary, final.amendments[0].reason, final.phoneCalls.length], [undefined, 'Final report', 1]);
    // Results acknowledged together (DE2).
    const crp = await place({ testIds: ['crp'] }), crpId = `order:${maya}:${crp.id}`;
    await step(crpId, { status: 'Specimen received' });
    await lab(`/lab-results/${encodeURIComponent(crpId)}/release`, 'POST', { patientId: maya, values: { crp: 3 }, expectedVersion: 0 }, 'laboratory');
    const items = [renalId, crpId].map(sourceId => ({ sourceType: 'lab', sourceId }));
    assert.equal((await doctor('/acknowledgements', 'POST', { items: [items[0], items[0]] })).status, 400);
    response = await doctor('/acknowledgements', 'POST', { items });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.acknowledgements.filter(item => [renalId, crpId].includes(item.sourceId)).length, 2);
    // A Gram stain and culture ordered on the PD effluent already taken (L9/RS5).
    const effluent = await place({ testIds: ['pdwbc', 'pdneut'] }), effluentId = `order:${maya}:${effluent.id}`;
    await step(effluentId, { status: 'Collected', at: minutesAgo(40) }, doctor, 'clinician');
    response = await doctor('/orders', 'POST', { patientId: maya, testIds: ['pdgram', 'pdculture'], timing: 'now', priority: 'urgent', sameSampleOf: effluent.id });
    assert.equal(response.status, 200, response.data.error);
    const added = response.data.orders.filter(order => order.sameSampleOf === effluent.id);
    assert.equal(added.length, 2);
    assert.ok(added.every(order => response.data.staffUpdates.find(item => item.id === `order:${maya}:${order.id}`)?.collectedAt === minutesAgo(40)));
    // X18: a collection on the wrong order is undone by the ward with a reason until the laboratory receives it.
    const wrong = await place({ testIds: ['tsh'] }), wrongId = `order:${maya}:${wrong.id}`;
    assert.equal((await step(wrongId, { status: 'Awaiting collection', reason: 'x' }, doctor, 'clinician')).status, 409, 'nothing to undo yet');
    await step(wrongId, { status: 'Collected', site: 'Left antecubital vein' }, doctor, 'clinician');
    assert.equal((await step(wrongId, { status: 'Awaiting collection' }, doctor, 'clinician')).status, 400, 'a reason is required');
    response = await step(wrongId, { status: 'Awaiting collection', reason: 'Recorded on the wrong order' }, doctor, 'clinician');
    assert.equal(response.status, 200, response.data.error);
    update = response.data.staffUpdates.find(item => item.id === wrongId);
    assert.deepEqual([update.status, update.collectedAt, update.collectionSite, update.history.at(-1).reason], ['Awaiting collection', undefined, undefined, 'Recorded on the wrong order']);
    await step(wrongId, { status: 'Collected' }, doctor, 'clinician');
    await step(wrongId, { status: 'Specimen received' });
    assert.equal((await step(wrongId, { status: 'Awaiting collection', reason: 'Wrong order' }, doctor, 'clinician')).status, 409, 'after receipt the laboratory handles it');
  } finally { await app.close(); }
});

test('only the laboratory transcribes external results and clinical review stays separate', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), lab = await app.as('demo-anneli');
    const path = '/lab-results/external', external = body => lab(path, 'POST', body, 'laboratory');
    const source = { patientId: maya, lab: 'Demo reference laboratory', time: minutesAgo(26 * 60) };
    const body = { ...source, values: { crp: 182, creatinine: 140 } };
    for (const actor of [doctor, nurse]) {
      assert.equal((await actor(path, 'POST', body)).status, 403);
      assert.equal((await actor(path, 'POST', body, 'laboratory')).status, 403);
    }
    const workspace = await lab('/workspace', 'GET', undefined, 'laboratory');
    const restricted = workspace.data.records.find(record => record.restricted);
    assert.ok(restricted, 'unrelated chart in fixture');
    assert.equal((await external({ ...body, patientId: restricted.patient.id })).status, 403);
    const custom = { name: 'Demo marker A', value: '< 2,1', unit: 'U/L', reference: '0–3' };
    for (const invalid of [{ ...body, lab: '' }, { ...body, time: minutesAgo(-30) }, { ...body, values: { histology: 1 } },
      { ...body, values: { pocglucose: 4 } }, { ...body, values: { unknown: 9 } }, { ...body, custom }, { ...source, custom: null },
      ...[{ name: ' ' }, { value: '' }, { value: 3 }, { name: 'x'.repeat(121) }, { unit: [] }, { reference: 'a\nb' }, { testId: 'crp' }].map(change => ({ ...source, custom: { ...custom, ...change } }))]) {
      assert.equal((await external(invalid)).status, 400, JSON.stringify(invalid));
    }
    let response = await external(body);
    assert.equal(response.status, 200, response.data.error);
    const row = response.data.labResults.find(item => item.external);
    assert.deepEqual([row.status, row.external.lab, row.time, row.orderId], ['Released', source.lab, source.time, null]);
    const crp = response.data.records.find(record => record.patient.id === maya).observations.find(item => item.id === `${row.id}:crp`);
    assert.deepEqual([crp.value, crp.external, crp.source], [182, true, source.lab]);
    response = await external({ ...source, micro: { material: 'Urine', growth: true, organisms: [{ organismId: 'ecoli', quantity: '', mic: {}, sir: { cro: 'R' } }], comment: '' } });
    assert.equal(response.status, 200, 'an external culture');
    assert.equal(response.data.labResults.find(item => item.external && item.micro).label, 'External culture');
    response = await external({ ...source, custom });
    assert.equal(response.status, 200);
    const report = response.data.labResults.find(item => item.custom);
    assert.deepEqual(report.custom, custom);
    assert.equal(report.enteredBy, 'Anneli Kõiv');
    assert.ok(!response.data.records.find(record => record.patient.id === maya).observations.some(item => item.resultId === report.id));
    assert.ok(!response.data.acknowledgements.some(item => item.sourceId.startsWith('EXT-')));
    const review = await doctor('/acknowledgements', 'POST', { sourceType: 'lab', sourceId: report.id, expectedVersion: 1 });
    assert.equal(review.status, 200);
    assert.ok(review.data.acknowledgements.some(item => item.sourceId === report.id && item.userId === 'demo-andres'));
  } finally { await app.close(); }
});

test('SIM12 4X2: a procedure is completed with its protocol, and a specimen becomes a linked histology order', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), radiologist = await app.as('demo-indrek');
    let response = await doctor('/service-orders', 'POST', { patientId: maya, encounterId: 'current', serviceId: 'services-gastroscopy', priority: 'Urgent', plannedAt: minutesAgo(-60), fields: { 'Anticoagulant or antiplatelet medicine in use': false } });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const order = response.data.serviceOrders.at(-1);
    assert.equal((await doctor(`/service-orders/${order.id}/accept`, 'POST', { expectedVersion: 1 })).status, 200);
    const protocol = { endAt: minutesAgo(10), operator: 'Andres Tamm', sedation: 'Conscious sedation', specimen: 'Gastric antrum biopsy ×2', device: '' };
    assert.equal((await doctor(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 2, performedAt: minutesAgo(40), protocol: { ...protocol, sedation: 'Hypnosis' } })).status, 400);
    assert.equal((await doctor(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 2, performedAt: minutesAgo(40), protocol: { ...protocol, endAt: minutesAgo(50) } })).status, 400, 'the end is not before the start');
    response = await doctor(`/service-orders/${order.id}/done`, 'POST', { expectedVersion: 2, performedAt: minutesAgo(40), findings: 'Antral gastritis.', protocol });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const done = response.data.serviceOrders.find(item => item.id === order.id), histology = response.data.orders.find(item => item.id === done.protocol.specimenOrderId);
    assert.deepEqual([done.status, done.protocol.sedation, done.protocol.endAt, done.protocol.device], ['Done', 'Conscious sedation', minutesAgo(10), undefined]);
    assert.deepEqual([histology.testIds, histology.surgicalSpecimen.site], [['histology'], 'Gastric antrum biopsy ×2']);
    // Interventional radiology (port removal) signs its report with the protocol.
    response = await doctor('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', modality: 'us', region: 'chest', contrast: false, priority: 'Urgent', question: 'Port removal for line infection.', scheduledAt: '2026-12-04T12:00:00+02:00' });
    const imaging = response.data.imagingOrders.at(-1), id = `event:${maya}:imaging-${imaging.id}`, route = `/imaging-reports/${encodeURIComponent(id)}`;
    assert.equal((await radiologist('/staff', 'POST', { id, patientId: maya, role: 'radiology', status: 'In progress' }, 'radiology')).status, 200);
    response = await radiologist(`${route}/sign`, 'POST', { patientId: maya, report: { findings: 'Port removed intact.', impression: 'Uncomplicated port removal.' }, expectedVersion: 0, performedAt: minutesAgo(20), protocol: { operator: 'Indrek Kask', sedation: 'Local anaesthesia', device: 'Implanted port removed' } }, 'radiology');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.imagingReports.find(item => item.id === id).protocol.device, 'Implanted port removed');
  } finally { await app.close(); }
});

test('SIM12 1D13: cultures and group and screen chosen in one dialog are saved as one order each', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const response = await doctor('/orders', 'POST', { patientId: maya, testIds: ['crp', 'bloodculture', 'culture', 'groupscreen'], material: 'Urine', sets: 2, timing: 'now', priority: 'urgent' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const placed = response.data.orders.slice(-4), of = id => placed.find(item => item.testIds.join() === id);
    assert.deepEqual(placed.map(item => item.testIds.join()).sort(), ['bloodculture', 'crp', 'culture', 'groupscreen']);
    assert.deepEqual([of('bloodculture').sets, of('culture').material, of('crp').material], [2, 'Urine', undefined]);
  } finally { await app.close(); }
});

test('SIM13 3X2/5X1: an imaging study keeps its typed start time beside the finish time of its report', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), radiologist = await app.as('demo-indrek');
    const order = (await doctor('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', modality: 'xr', region: 'pelvis', contrast: false, priority: 'Urgent', question: 'Fall. Fracture?', scheduledAt: null })).data.imagingOrders.at(-1);
    const id = `event:${maya}:imaging-${order.id}`, route = `/imaging-reports/${encodeURIComponent(id)}/sign`;
    assert.equal((await radiologist('/staff', 'POST', { id, patientId: maya, role: 'radiology', status: 'In progress', at: minutesAgo(30) }, 'radiology')).status, 200);
    const draft = { patientId: maya, report: { findings: 'No fracture.', impression: 'Normal pelvis.' }, expectedVersion: 0 };
    const response = await radiologist(route, 'POST', { ...draft, performedAt: minutesAgo(20) }, 'radiology');
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.staffUpdates.find(item => item.id === id).history.slice(0, 2).map(item => [item.status, item.at]), [['In progress', minutesAgo(30)], ['Performed', minutesAgo(20)]]);
  } finally { await app.close(); }
});

test('SIM13 3X3: the radiologist records the contrast volume, batch and reaction of a contrast study', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), radiologist = await app.as('demo-indrek');
    const create = await doctor('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', modality: 'ct', region: 'head', contrast: true, priority: 'Urgent', question: 'Sudden weakness. Stroke?', scheduledAt: null });
    assert.equal(create.status, 200, create.data.error);
    const order = create.data.imagingOrders.at(-1), id = `event:${maya}:imaging-${order.id}`, route = `/imaging-reports/${encodeURIComponent(id)}/sign`;
    assert.equal((await radiologist('/staff', 'POST', { id, patientId: maya, role: 'radiology', status: 'In progress' }, 'radiology')).status, 200);
    const draft = { patientId: maya, report: { findings: 'No haemorrhage.', impression: 'No acute finding.' }, expectedVersion: 0 };
    assert.equal((await radiologist(route, 'POST', { ...draft, contrastUse: { volumeMl: 0, lot: 'A1', reaction: 'None' } }, 'radiology')).status, 400);
    assert.equal((await radiologist(route, 'POST', { ...draft, contrastUse: { volumeMl: 80, lot: 'A1', reaction: 'Anaphylaxis' } }, 'radiology')).status, 400);
    const response = await radiologist(route, 'POST', { ...draft, contrastUse: { volumeMl: 80, lot: ' LOT-7 ', reaction: 'Mild' } }, 'radiology');
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.imagingReports.find(item => item.id === id).contrastUse, { volumeMl: 80, lot: 'LOT-7', reaction: 'Mild' });
    const plain = (await doctor('/imaging-orders', 'POST', { patientId: maya, encounterId: 'current', modality: 'xr', region: 'chest', contrast: false, priority: 'Urgent', question: 'Cough. Pneumonia?', scheduledAt: null })).data.imagingOrders.at(-1);
    const plainId = `event:${maya}:imaging-${plain.id}`;
    assert.equal((await radiologist('/staff', 'POST', { id: plainId, patientId: maya, role: 'radiology', status: 'In progress' }, 'radiology')).status, 200);
    assert.equal((await radiologist(`/imaging-reports/${encodeURIComponent(plainId)}/sign`, 'POST', { ...draft, contrastUse: { volumeMl: 80, lot: '', reaction: 'None' } }, 'radiology')).status, 400, 'no contrast on a plain study');
  } finally { await app.close(); }
});
