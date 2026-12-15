// SIM14 laboratory fixes: censored results ("<1"), release without forced "not done", the doctor message, one-draw receipt, the timeline entry and the gentamicin target.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { draftResult, resultFlag, notifiable, typedNumber } from '../ehr/lab-results.js';
import { chronologyEvents } from '../ehr/chronology.js';
import { clinicalWorkItems } from '../ehr/clinical-worklist.js';
import { demoNow, tests } from '../ehr/model.js';
import { referenceFor } from '../ehr/infection-oncology.js';

const maya = 'DEMO-2048';
const minutesAgo = minutes => new Date(Date.parse(demoNow) - minutes * 60000).toISOString();

test('3L1: a value below or above the measuring range keeps its sign and flags only on its own side', () => {
  assert.deepEqual(typedNumber('< 1'), ['<', 1]);
  assert.deepEqual(typedNumber('>2000'), ['>', 2000]);
  assert.deepEqual(typedNumber('2,5'), ['', 2.5]);
  assert.ok(Number.isNaN(typedNumber('<<1')[1]));
  assert.deepEqual(draftResult(['crp'], { values: { crp: 1 }, censored: { crp: '<' } }, true), { values: { crp: 1 }, censored: { crp: '<' } });
  assert.throws(() => draftResult(['crp'], { values: { crp: 1 }, censored: { crp: '≤' } }, true), /< or >/);
  assert.throws(() => draftResult(['crp', 'pct'], { values: { crp: 1 }, censored: { pct: '<' } }, true), /< or >/, 'a sign needs a value');
  assert.throws(() => draftResult(['crp'], { values: { crp: 1 }, censored: [] }, true), /< or >/);
  assert.equal(resultFlag('crp', 1, { censored: { crp: '<' } }), '', '<1 against 0–5 is normal');
  assert.equal(resultFlag('crp', 10, { censored: { crp: '<' } }), '', '<10 may still be normal');
  assert.equal(resultFlag('crp', 5, { censored: { crp: '>' } }), 'high', '>5 is above 0–5');
  assert.equal(resultFlag('plt', 150, { censored: { plt: '<' } }), 'low');
  assert.equal(notifiable({ values: { crp: 1 }, censored: { crp: '<' } }), false);
});

test('1L2: release reports the entered analytes; blank panel analytes are not marked not done', () => {
  assert.deepEqual(draftResult(['hb', 'wbc', 'plt', 'mcv'], { values: { hb: 101, plt: 96 } }, true), { values: { hb: 101, plt: 96 } });
  assert.throws(() => draftResult(['hb', 'wbc'], { values: {} }, true), /at least one/);
});

test('4L2: the gentamicin trough range is the < 2 mg/L target', () => {
  assert.deepEqual(tests.gentamicin.reference, [0, 2]);
  assert.equal(referenceFor('gentamicin', 'cobas', null, []).basis, 'Therapeutic target');
  assert.equal(resultFlag('gentamicin', 2.3), 'high');
});

test('4N12: an ordered test carries its released result in one timeline entry', () => {
  const record = { patient: { id: 'P1' }, encounters: [{ id: 'stay' }], observations: [{ id: 'O1', resultId: 'R1', testId: 'bilirubin', encounterId: 'stay', time: minutesAgo(60), value: 210 }] };
  const events = [{ id: 'order-ORD-1', orderId: 'ORD-1', encounterId: 'stay', type: 'laboratory', time: minutesAgo(60), status: 'Done' }];
  const rows = chronologyEvents(record, events, [{ id: 'R1', orderId: 'ORD-1', patientId: 'P1', encounterId: 'stay', time: minutesAgo(60), releasedAt: minutesAgo(5), status: 'Released' }]);
  assert.deepEqual(rows.map(row => [row.id, row.category]), [['order-ORD-1', 'results']]);
});

test('lab API: a censored value is stored, shown on the observation and amendable; the doctor gets a laboratory message; one draw is received at once', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), lab = await app.as('demo-anneli'), nurse = await app.as('demo-jaana');
    const place = async body => (await doctor('/orders', 'POST', { patientId: maya, timing: 'now', priority: 'routine', ...body })).data.orders.at(-1);
    const crp = await place({ testIds: ['crp'] }), coag = await place({ panelId: 'coag' }), renal = await place({ panelId: 'renal' });
    const [crpId, coagId, renalId] = [crp, coag, renal].map(order => `order:${maya}:${order.id}`);
    const receive = (body, caller = lab, role = 'laboratory') => caller('/staff', 'POST', { id: crpId, patientId: maya, role: 'laboratory', status: 'Specimen received', at: minutesAgo(10), ...body }, role);

    // 1L6: receipt of one draw records the other orders of that draw too; a wrong item undoes the whole step.
    assert.equal((await receive({ sameDraw: [coagId, 'order:DEMO-2051:ORD-9999'] })).status, 404, 'another patient\'s or unknown item');
    let response = await receive({ sameDraw: [crpId] });
    assert.equal(response.status, 400, 'the item itself is not a second item');
    assert.ok([400, 409].includes((await receive({ sameDraw: [coagId], status: 'In progress' })).status), 'only collection or receipt');
    assert.equal((await receive({ sameDraw: [coagId] }, doctor, 'clinician')).status, 403);
    response = await receive({ sameDraw: [coagId, renalId] });
    assert.equal(response.status, 200, response.data.error);
    for (const id of [crpId, coagId, renalId]) assert.deepEqual((({ status, receivedAt }) => [status, receivedAt])(response.data.staffUpdates.find(item => item.id === id)), ['Specimen received', minutesAgo(10)]);

    // 3L1: "<1" is stored with its sign, joins the observations and can be corrected to a plain value.
    const route = `/lab-results/${encodeURIComponent(crpId)}`;
    assert.equal((await lab(`${route}/release`, 'POST', { patientId: maya, values: { crp: 1 }, censored: { crp: '=' }, expectedVersion: 0 }, 'laboratory')).status, 400);
    response = await lab(`${route}/release`, 'POST', { patientId: maya, values: { crp: 1 }, censored: { crp: '<' }, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.labResults.find(item => item.id === crpId).censored, { crp: '<' });
    let observation = (await doctor('/workspace')).data.records.find(record => record.patient.id === maya).observations.find(item => item.resultId === crpId);
    assert.deepEqual([observation?.value, observation?.censored], [1, '<']);
    // The exports keep the sign: FHIR comparator, HL7 structured numeric; "<1" is not flagged.
    const fhirCrp = (await doctor('/fhir/Observation?patient=' + maya)).data.entry.map(item => item.resource).find(item => item.id === `${maya}.${crpId}:crp`.replace(/[^A-Za-z0-9.-]/g, '-'));
    assert.deepEqual([fhirCrp?.valueQuantity.value, fhirCrp?.valueQuantity.comparator, fhirCrp?.interpretation], [1, '<', undefined]);
    assert.match((await doctor(`/patients/${maya}/hl7`)).data.messages.find(item => item.text.includes(crpId)).text, /OBX\|1\|SN\|crp\^[^|]*\|\|<\^1\|/);
    response = await lab(`${route}/amend`, 'POST', { patientId: maya, values: { crp: 1 }, expectedVersion: 1, reason: 'Measured within range' }, 'laboratory');
    assert.equal(response.status, 200, response.data.error);
    const amended = response.data.labResults.find(item => item.id === crpId);
    assert.deepEqual([amended.censored, amended.amendments[0].censored], [undefined, { crp: '<' }]);

    // 1L2: a panel releases with blank analytes left unreported.
    response = await lab(`/lab-results/${encodeURIComponent(coagId)}/release`, 'POST', { patientId: maya, values: { inr: 1.1 }, expectedVersion: 0 }, 'laboratory');
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.labResults.find(item => item.id === coagId).notDone, undefined);

    // 4L1: a non-critical result needing action reaches the ordering doctor's My work as a colleague message.
    const message = `/lab-results/${encodeURIComponent(coagId)}/message`;
    assert.equal((await doctor(message, 'POST', { text: 'Check INR' })).status, 403, 'only the laboratory');
    assert.equal((await lab(message, 'POST', { text: '' }, 'laboratory')).status, 400);
    assert.equal((await lab(message, 'POST', { text: 'Check', urgent: 'yes' }, 'laboratory')).status, 400);
    assert.equal((await lab('/lab-results/NOPE/message', 'POST', { text: 'Check' }, 'laboratory')).status, 404);
    response = await lab(message, 'POST', { text: 'Gentamicin trough 2,3 mg/L above the < 2 target.', urgent: true }, 'laboratory');
    assert.equal(response.status, 200, response.data.error);
    const sent = response.data.labResults.find(item => item.id === coagId).doctorMessages;
    assert.deepEqual([sent.length, sent[0].recipientIds, sent[0].urgent, sent[0].by], [1, ['demo-andres'], true, 'Anneli Kõiv']);
    const data = (await doctor('/workspace')).data;
    const work = clinicalWorkItems({ records: data.records, state: data, user: data.currentUser, now: data.now }).filter(item => item.kind === 'message');
    assert.deepEqual(work.map(item => [item.label, item.detail, item.critical]), [['Gentamicin trough 2,3 mg/L above the < 2 target.', 'Anneli Kõiv', true]]);
    assert.equal(((await nurse('/workspace')).data.teamwork?.messages || []).length, 0, 'other staff do not see it');
  } finally { await app.close(); }
});
