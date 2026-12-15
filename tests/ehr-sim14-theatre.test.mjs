// SIM14 theatre: an emergency caesarean at night, structured consent and the operation on the chart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { staff } from '../ehr/care-teams.js';
import { translate } from '../ehr/i18n.js';
import { caesareanUrgencies, seedConfig, draftRequest, readiness, readinessGaps, onCallAnaesthetists, blankCase } from '../ehr/or-icu.js';
import samples from '../ehr/catalogue-samples.js';

const nora = 'DEMO-2062';

test('the caesarean section is an operation of the service list with its NCSP code and Estonian name', () => {
  const caesarean = seedConfig.services.find(item => item.id === 'caesarean');
  assert.deepEqual([caesarean.category, caesarean.ncsp, caesarean.minutes], ['Operation', 'MCA10', 60]);
  const record = { patient: { id: nora }, encounters: [{ id: 'current', status: 'Active' }], diagnoses: [] };
  const request = draftRequest({ patientId: nora, encounterId: 'current', priority: 'Emergency', urgency: 'Immediate', serviceId: 'caesarean', surgeonId: 'demo-helenorg', desiredDate: '2026-12-04', indication: 'HELLP', isolation: false, diagnosisCode: null, fields: {} }, { record, config: seedConfig, people: staff, now: '2026-12-04T00:55:00Z' });
  assert.equal(request.label, 'Caesarean section');
  const draft = (urgency, priority, serviceId = 'caesarean') => draftRequest({ ...request, urgency, priority, serviceId }, { record, config: seedConfig, people: staff, now: '2026-12-04T00:55:00Z' });
  for (const [index, urgency] of caesareanUrgencies.entries()) {
    const priority = index < 2 ? 'Emergency' : 'Elective';
    assert.equal(draft(urgency, priority).urgency, urgency);
    assert.throws(() => draft(urgency, priority, 'hernia'), { status: 400 });
    assert.throws(() => draft(urgency, index < 2 ? 'Elective' : 'Emergency'), { status: 400 });
  }
  assert.equal(translate('et', 'Caesarean section'), 'Keisrilõige');
  // 2O9: the sample procedure catalogue has clinical names, not "Demo A".
  assert.ok(samples.ncsp.rows.every(([, label]) => !/^Demo\b/.test(label)));
  assert.equal(samples.ncsp.rows.find(([code]) => code === 'MCA10')[1], 'Keisrilõige emaka alumises segmendis');
});

test('the on-call roster names the anaesthetists by their accounts; readiness shows who recorded an item', () => {
  assert.deepEqual(onCallAnaesthetists(seedConfig, staff, '2026-12-04').map(person => person.id), ['demo-liis']);
  assert.deepEqual(onCallAnaesthetists({ onCall: [{ label: 'Nobody Known', weekdays: '1,2,3,4,5,6,7' }] }, staff, '2026-12-04'), []);
  const op = { ...blankCase(), category: 'Operation', fields: {}, assessment: { lastSolids: '2026-12-04T00:00:00Z', savedBy: 'Liis Saar' }, preparation: { consent: { by: 'Helen Org', at: '2026-12-04T00:50:00Z', givenBy: 'Patient', method: 'Verbal' } } };
  const items = readiness(op);
  assert.equal(items.find(item => item.label === 'Fasting recorded').by, 'Liis Saar', '2An6: the anaesthetist, not the ward nurse');
  assert.equal(items.find(item => item.label === 'Consent for surgery').by, 'Helen Org');
  assert.ok(!readinessGaps(op, 'complete').includes('Consent for surgery'));
});

test('an emergency request calls the on-call anaesthetist, who confirms it with a room and now; consent is structured', async () => {
  const app = await fixture();
  try {
    const helen = await app.as('demo-helenorg'), liis = await app.as('demo-liis');
    await helen(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    let response = await liis('/workspace');
    assert.ok(response.data.records.find(item => item.patient.id === nora).restricted, 'Before the call the anaesthetist cannot read the chart');
    const request = { patientId: nora, encounterId: 'current', priority: 'Emergency', urgency: 'Immediate', serviceId: 'caesarean', surgeonId: 'demo-helenorg', desiredDate: '2026-12-04', indication: 'Severe pre-eclampsia with HELLP; category 1', isolation: false, diagnosisCode: null, fields: {} };
    response = await helen('/operations', 'POST', request);
    assert.equal(response.status, 200, response.data.error);
    let op = response.data.orIcu.operations.at(-1);
    assert.equal(response.data.tasks.filter(task => task.assignedTo === 'demo-liis' && task.label === 'Emergency operation: anaesthetist called').length, 1, '2An1: the on-call anaesthetist is called');
    // An elective request calls nobody.
    response = await helen('/operations', 'POST', { ...request, priority: 'Elective', urgency: null, serviceId: 'hernia' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.tasks.filter(task => task.label === 'Emergency operation: anaesthetist called').length, 1);

    // The call gives the anaesthetist the chart, so the case is on her board at once.
    response = await liis('/workspace');
    assert.ok(response.data.orIcu.operations.some(item => item.id === op.id), '2An2: the case is on the anaesthetist’s board');

    // Structured consent: who, how and when; a wrong method or a method on another item is refused.
    const prepare = body => helen(`/operations/${op.id}/prepare`, 'POST', { expectedVersion: op.version, ...body });
    assert.equal((await prepare({ itemId: 'consent', done: true, givenBy: 'Patient', method: 'Shouted' })).status, 400);
    assert.equal((await prepare({ itemId: 'fasting', done: true, method: 'Verbal' })).status, 400);
    response = await prepare({ itemId: 'consent', done: true, givenBy: 'Patient', method: 'Verbal' });
    assert.equal(response.status, 200, response.data.error);
    op = response.data.orIcu.operations.find(item => item.id === op.id);
    assert.deepEqual([op.preparation.consent.givenBy, op.preparation.consent.method, op.preparation.consent.by], ['Patient', 'Verbal', 'Helen Org']);

    // At night the anaesthetist books the emergency room now and confirms; the missing anaesthesia items need a reason.
    response = await liis(`/operations/${op.id}/plan`, 'POST', { theatreId: 'OR3', start: '2026-12-04T08:30:00.000Z', surgeonId: 'demo-helenorg', anaesthetistId: 'demo-liis', nurseId: null, nurseName: '', equipmentIds: [], expectedVersion: op.version });
    assert.equal(response.status, 200, response.data.error);
    op = response.data.orIcu.operations.find(item => item.id === op.id);
    response = await liis(`/operations/${op.id}/confirm`, 'POST', { expectedVersion: op.version });
    assert.equal(response.status, 409);
    assert.ok(!response.data.gaps.includes('Consent for surgery'), 'Recorded consent satisfies the check');
    response = await liis(`/operations/${op.id}/confirm`, 'POST', { override: 'Category 1 caesarean at night', expectedVersion: op.version });
    assert.equal(response.status, 200, response.data.error);
    op = response.data.orIcu.operations.find(item => item.id === op.id);
    assert.deepEqual([op.status, op.confirmation.by, op.confirmation.override.override], ['Scheduled', 'Liis Saar', 'Category 1 caesarean at night']);

    // 2O20: the chart shows the operation in progress, then done once the patient has left the room.
    const event = data => data.records.find(item => item.patient.id === nora).events.find(item => item.operationId === op.id && item.type === 'procedure');
    response = await liis(`/operations/${op.id}/event`, 'POST', { key: 'in-room', expectedVersion: op.version });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(event(response.data).status, 'In progress');
    assert.match(event(response.data).detail, /Anaesthesia$/);
    op = response.data.orIcu.operations.find(item => item.id === op.id);
    response = await liis(`/operations/${op.id}/event`, 'POST', { key: 'out-room', expectedVersion: op.version });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(event(response.data).status, 'Done');
    assert.match(event(response.data).detail, /Surgery finished$/);
  } finally { await app.close(); }
});

test('a caesarean is requested by category: 1–2 are emergencies, 3–4 planned, and only for a caesarean', () => {
  const record = { patient: { id: nora }, encounters: [{ id: 'current', status: 'Active' }], diagnoses: [] };
  const draft = input => draftRequest({ patientId: nora, encounterId: 'current', serviceId: 'caesarean', surgeonId: 'demo-helenorg', desiredDate: '2026-12-04', indication: 'Pre-eclampsia', isolation: false, diagnosisCode: null, fields: {}, ...input }, { record, config: seedConfig, people: staff, now: '2026-12-04T00:55:00Z' });
  assert.equal(draft({ priority: 'Emergency', urgency: 'Category 1 (within 30 min)' }).urgency, 'Category 1 (within 30 min)');
  assert.equal(draft({ priority: 'Elective', urgency: 'Category 4 (elective)' }).priority, 'Elective');
  assert.throws(() => draft({ priority: 'Elective', urgency: 'Category 2 (within 75 min)' }), /categories 1 and 2 are emergencies/);
  assert.throws(() => draft({ priority: 'Emergency', urgency: 'Category 3' }), /categories 1 and 2 are emergencies/);
  assert.throws(() => draft({ serviceId: 'hernia', priority: 'Emergency', urgency: 'Category 1 (within 30 min)' }), /caesarean section only/);
  assert.equal(translate('et', 'Category 1 (within 30 min)'), '1. kategooria (30 min jooksul)');
});

test('category 1 calls the anaesthetist; anaesthetists read elective requests for pre-assessment, other doctors do not', async () => {
  const app = await fixture();
  try {
    const helen = await app.as('demo-helenorg'), liis = await app.as('demo-liis'), marko = await app.as('demo-marko');
    await helen(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    const request = { patientId: nora, encounterId: 'current', priority: 'Elective', urgency: 'Category 4 (elective)', serviceId: 'caesarean', surgeonId: 'demo-helenorg', desiredDate: '2026-12-10', indication: 'Planned caesarean', isolation: false, diagnosisCode: null, fields: {} };
    assert.equal((await helen('/operations', 'POST', { ...request, serviceId: 'hernia' })).status, 400, 'Categories only for a caesarean');
    assert.equal((await helen('/operations', 'POST', { ...request, urgency: 'Category 1 (within 30 min)' })).status, 400, 'Category 1 is not elective');
    assert.ok((await liis('/workspace')).data.records.find(item => item.patient.id === nora).restricted);
    let response = await helen('/operations', 'POST', request);
    assert.equal(response.status, 200, response.data.error);
    const op = response.data.orIcu.operations.at(-1);
    assert.equal(response.data.tasks.filter(task => task.label === 'Emergency operation: anaesthetist called').length, 0, 'A category 4 caesarean calls nobody');
    // The elective request gives every anaesthetist the chart for the pre-assessment; the opening is logged as usual.
    response = await liis('/workspace');
    assert.ok(!response.data.records.find(item => item.patient.id === nora).restricted, 'The anaesthetist reads the chart before any call');
    assert.ok(response.data.orIcu.operations.some(item => item.id === op.id), 'The request is on her waiting list');
    assert.equal((await liis(`/patients/${nora}/access`, 'POST', {})).status, 200, 'She opens the chart without a reason');
    response = await marko('/workspace');
    assert.ok(response.data.records.find(item => item.patient.id === nora).restricted, 'A doctor outside anaesthesia gets no access from the request');
    assert.equal((await marko(`/patients/${nora}/access`, 'POST', {})).status, 400);
    // Category 1 counts as an emergency: it calls the on-call anaesthetist.
    response = await helen('/operations', 'POST', { ...request, priority: 'Emergency', urgency: 'Category 1 (within 30 min)', desiredDate: '2026-12-04', duplicateReason: 'Fetal bradycardia' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.tasks.filter(task => task.assignedTo === 'demo-liis' && task.label === 'Emergency operation: anaesthetist called').length, 1);
  } finally { await app.close(); }
});
