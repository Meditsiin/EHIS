import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { demoNow } from '../ehr/model.js';
import { calculateScore, findScore, prefillScore } from '../ehr/scores.js';
import { interventionSlots } from '../ehr/nursing.js';
import { serviceRows } from '../ehr/billing.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051';
const recordOf = (data, id = maya) => data.records.find(record => record.patient.id === id);
async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-nursing-clinical-'));
  const api = createEhrApi({ databasePath: path.join(directory, 'ehr'), simulation: true });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}/api/ehr`;
  async function as(userId) {
    let cookie;
    const call = async (route, method = 'GET', body) => {
      const response = await fetch(origin + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    await call('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
    if (userId !== 'demo-andres') assert.equal((await call('/session', 'POST', { userId, password: demoPassword })).status, 200);
    return call;
  }
  return { as, async close() { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}
const taskBody = (more = {}) => ({ patientId: maya, assignedTo: 'demo-jaana', label: 'Nursing order', body: 'Clinical worksheet scenario', dueAt: demoNow, priority: 'Normal', repeat: { count: 1, everyHours: 24 }, ...more });
const ok = async (client, route, body, method = 'POST') => { const result = await client(route, method, body); assert.equal(result.status, 200, route + ': ' + JSON.stringify(result.data)); return result.data; };

test('NRS-2002 and CAM-ICU calculate thresholds, unassessable sedation and record prefill', () => {
  const nrs = findScore({}, 'nrs2002'), cam = findScore({}, 'camicu');
  assert.deepEqual(calculateScore(findScore({}, 'vas'), { vas: 60 }), { total: 60, display: '60 mm', band: 'Moderate pain', tone: 'amber' });
  assert.equal(calculateScore(nrs, { nutrition: 1, disease: 1, age: 1, bmi: 21.3 }).total, 3, 'BMI contextual only; age adds one');
  assert.equal(calculateScore(nrs, { nutrition: 1, disease: 1, age: 0 }).band, 'Below nutritional risk threshold');
  assert.equal(calculateScore(nrs, { nutrition: 3, disease: 3, age: 1 }).total, 7);
  assert.throws(() => calculateScore(nrs, { nutrition: 1, disease: 4, age: 0 }));
  assert.equal(prefillScore(nrs, { dob: '1950-01-01', weightKg: 80, heightCm: 200 }).bmi, 20);
  for (const acute of [0, 1]) for (const inattention of [0, 1]) for (const thinking of [0, 1]) for (const rass of [0, 1, 2, 5, 6, 9]) {
    const expected = rass < 2 ? -1 : Number(Boolean(acute && inattention && (rass !== 5 || thinking)));
    assert.equal(calculateScore(cam, { acute, inattention, thinking, rass }).total, expected, JSON.stringify({ acute, inattention, thinking, rass }));
  }
  assert.equal(prefillScore(cam, {}, { patient: {}, scores: [{ scoreId: 'rass', at: demoNow, values: { level: 7 }, status: 'Recorded' }] }).rass, 2, 'RASS -3 in prior record becomes index2 for CAM-ICU');
});

test('five physician nursing orders support bulk completion and score tasks retain next-shift ownership', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), next = await app.as('demo-piret'), student = await app.as('demo-kai');
    assert.equal((await student('/tasks', 'POST', taskBody())).status, 403);
    let data;
    for (let index = 1; index <= 5; index++) data = await ok(doctor, '/tasks', taskBody({ label: `Nursing order ${index}` }));
    const tasks = data.tasks.filter(task => task.label.startsWith('Nursing order '));
    assert.equal(tasks.length, 5); assert.ok(tasks.every(task => task.assignedTo === 'demo-jaana' && task.kind === 'nursing'));
    assert.equal((await nurse('/workspace')).data.teamwork.notices.filter(row => row.label === 'New task assigned').length, 5, 'The assignee gets a notice per assigned task');
    assert.equal((await next('/tasks/complete', 'POST', { items: [{ id: tasks[0].id, expectedVersion: 1 }] })).status, 403);
    data = await ok(nurse, '/tasks/complete', { items: tasks.slice(0, 3).map(task => ({ id: task.id, expectedVersion: task.version })) });
    assert.deepEqual(tasks.map(task => data.tasks.find(row => row.id === task.id).status), ['done', 'done', 'done', 'open', 'open']);
    data = await ok(doctor, '/tasks', taskBody({ label: 'Daily delirium assessment', scoreId: 'camicu', repeat: { count: 2, everyHours: 24 } }));
    const assessments = data.tasks.filter(task => task.label === 'Daily delirium assessment');
    assert.equal((await doctor('/tasks', 'POST', taskBody({ assignedTo: 'demo-social', scoreId: 'camicu' }))).status, 400);
    assert.equal((await nurse('/tasks/' + assessments[0].id + '/assign', 'POST', { assignedTo: 'demo-social', reason: 'Wrong role', expectedVersion: 1 })).status, 400);
    assert.equal(assessments.length, 2); assert.equal(Date.parse(assessments[1].dueAt) - Date.parse(assessments[0].dueAt), 86400000);
    assert.equal((await nurse('/tasks/complete', 'POST', { items: [{ id: assessments[0].id, expectedVersion: 1 }] })).status, 403, 'A score task requires its score');
    await ok(doctor, `/patients/${maya}/details/location`, { value: { setting: 'Inpatient', ward: 'ICU', bed: '1' } }, 'PUT');
    assert.equal(recordOf((await next('/workspace')).data).restricted, true, 'Other-ward nurse initially has no care relationship');
    data = await ok(nurse, `/tasks/${assessments[0].id}/assign`, { assignedTo: 'demo-piret', expectedVersion: 1, reason: 'Next shift takes responsibility' });
    const handed = data.tasks.find(task => task.id === assessments[0].id);
    const receiving = (await next('/workspace')).data;
    assert.equal(recordOf(receiving).restricted, undefined, 'Explicit open assignment provides a care relationship across wards');
    assert.ok(receiving.tasks.some(task => task.id === handed.id), 'Receiving nurse sees the task');
    assert.equal(handed.assignedTo, 'demo-piret'); assert.equal(handed.handover.from, 'Jaana Ilves');
    const scoreBody = { patientId: maya, encounterId: 'current', scoreId: 'camicu', values: { acute: 1, inattention: 1, rass: 5, thinking: 1 }, correction: null, taskId: handed.id };
    assert.equal((await nurse('/scores', 'POST', scoreBody)).status, 409);
    assert.equal((await next('/scores', 'POST', { ...scoreBody, taskId: assessments[1].id })).status, 409, 'Tomorrow is not complete');
    data = await ok(next, '/scores', scoreBody);
    const completed = data.tasks.find(task => task.id === handed.id), result = recordOf(data).scores.find(score => score.id === completed.resultId);
    assert.equal(completed.status, 'done'); assert.equal(result.total, 1); assert.equal(result.byId, 'demo-piret');
    assert.equal(data.tasks.find(task => task.id === assessments[1].id).status, 'open');
    await ok(doctor, `/patients/${maya}/details/location`, { value: { setting: 'Inpatient', ward: 'ICU', bed: '2' } }, 'PUT');
    data = await ok(nurse, '/scores', { patientId: maya, encounterId: 'current', scoreId: 'nrs2002', values: { nutrition: 1, disease: 1, age: 1 }, correction: null });
    assert.ok(recordOf(data).scores.some(score => score.id === result.id), 'Prior scores continue after transfer');
  } finally { await app.close(); }
});

test('wound photographs stay patient-linked and serial measurements survive corrected markers', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    let data = await ok(nurse, '/body-marks', { patientId: maya, encounterId: 'current', view: 'Front', x: 65, y: 170, kind: 'Wound', comment: 'Surgical wound' });
    let mark = recordOf(data).bodyMarks.at(-1);
    const measurement = { expectedVersion: mark.version, lengthCm: 3.2, widthCm: 1.5, depthCm: 0.3, time: demoNow, note: 'Baseline' };
    assert.equal((await nurse(`/body-marks/${mark.id}/measurement`, 'POST', { ...measurement, depthCm: -1 })).status, 400);
    data = await ok(nurse, `/body-marks/${mark.id}/measurement`, measurement);
    data = await ok(nurse, `/body-marks/${mark.id}/measurement`, { ...measurement, expectedVersion: 2, lengthCm: 2.8, note: 'Reassessment' });
    mark = recordOf(data).bodyMarks.find(row => row.id === mark.id);
    assert.deepEqual(mark.measurements.map(row => row.lengthCm), [3.2, 2.8]);
    const photo = { patientId: maya, encounterId: 'current', bodyMarkId: mark.id, title: 'Surgical wound baseline', category: 'Clinical photo', keywords: 'wound', fileName: 'wound.png', mime: 'image/png', data: Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex').toString('base64') };
    assert.equal((await nurse('/attachments', 'POST', { ...photo, patientId: leo })).status, 400, 'A wound from another patient cannot be selected');
    data = await ok(nurse, '/attachments', photo);
    assert.ok(data.interop.attachments.some(file => file.bodyMarkId === mark.id && file.patientId === maya));
    data = await ok(nurse, `/body-marks/${mark.id}/remove`, { expectedVersion: mark.version, reason: 'Correction: wrong position' });
    assert.equal(recordOf(data).bodyMarks.find(row => row.id === mark.id).measurements.length, 2);
    assert.equal((await nurse(`/body-marks/${mark.id}/measurement`, 'POST', { ...measurement, expectedVersion: mark.version + 1 })).status, 409);
  } finally { await app.close(); }
});

test('overdue prevention transfers responsibility without completing the missed intervention', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), next = await app.as('demo-piret');
    await ok(nurse, `/nursing/patients/${maya}/problems`, { diagnosisId: 'ND-MOB', goal: 'Protect skin', interventions: [{ id: 'reposition', everyHours: 2 }], outcomes: ['mobility-kept'] });
    await ok(nurse, '/simulation/clock', { now: '2026-12-04T14:00' });
    let data = (await nurse('/workspace')).data;
    const problem = data.nursing.entries.find(entry => entry.patientId === maya && entry.kind === 'problem' && entry.interventions.some(item => item.id === 'reposition'));
    assert.ok(problem, 'Seed has a prevention care plan');
    const slot = interventionSlots(problem, data.nursing.entries, new Date(Date.parse(data.now) - 86400000).toISOString(), data.now).find(slot => !slot.done && slot.interventionId === 'reposition');
    assert.ok(slot);
    assert.ok(Date.parse(slot.at) < Date.parse(data.now), 'The missed intervention is overdue at the API clock time');
    const source = { problemId: problem.id, interventionId: slot.interventionId, at: slot.at };
    const body = taskBody({ label: 'Overdue repositioning', assignedTo: 'demo-piret', source });
    data = await ok(nurse, '/tasks', body);
    const task = data.tasks.find(task => task.source?.problemId === problem.id);
    assert.equal(task.priority, 'High'); assert.equal(task.status, 'open'); assert.equal(task.source.at, slot.at);
    assert.equal((await nurse('/tasks', 'POST', body)).status, 409);
    data = await ok(next, '/tasks/complete', { items: [{ id: task.id, expectedVersion: task.version }] });
    assert.equal(interventionSlots(problem, data.nursing.entries, new Date(Date.parse(slot.at) - 1).toISOString(), new Date(Date.parse(slot.at) + 1).toISOString())[0].done, false, 'Acknowledging handover never fabricates performed care');
  } finally { await app.close(); }
});

test('monitor bindings prevent wrong wristbands, duplicate import and cross-patient carry-over on bed reuse', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    const initial = (await nurse('/workspace')).data;
    for (const id of [maya, leo]) await ok(nurse, `/patients/${id}/details/careProfile`, { value: 'Intensive care' }, 'PUT');
    await ok(nurse, `/patients/${maya}/details/location`, { value: { setting: 'Inpatient', ward: 'ICU', bed: '1' } }, 'PUT');
    assert.equal((await nurse(`/icu/${maya}/monitor`, 'POST', {})).status, 409);
    const link = { action: 'link', deviceId: 'monitor-1', wristband: maya, expectedVersion: 0 };
    assert.equal((await nurse(`/icu/${maya}/monitor-link`, 'POST', { ...link, wristband: leo })).status, 409);
    let data = await ok(nurse, `/icu/${maya}/monitor-link`, link);
    data = await ok(nurse, `/icu/${maya}/monitor`, {});
    const binding = data.orIcu.icu.find(row => row.kind === 'monitorBinding');
    const imports = data.orIcu.icu.filter(row => row.kind === 'monitor');
    assert.equal(imports.length, 1); assert.ok(imports[0].sets.every(set => Date.parse(set.time) >= Date.parse(binding.linkedAt)));
    const firstIds = recordOf(data).vitals.filter(row => row.source === binding.deviceLabel).map(row => row.id);
    assert.equal((await nurse(`/icu/${maya}/monitor`, 'POST', {})).status, 409);
    assert.equal((await nurse(`/icu/${leo}/monitor-link`, 'POST', { ...link, wristband: leo, expectedVersion: binding.version })).status, 409);
    data = await ok(nurse, `/icu/${maya}/monitor-link`, { action: 'unlink', deviceId: link.deviceId, expectedVersion: binding.version });
    const unlinked = data.orIcu.icu.find(row => row.kind === 'monitorBinding');
    const lead = await app.as('demo-andres');
    assert.equal(data.bedStatuses['4b-12'], 'Cleaning');
    await ok(lead, '/beds/4b-12', { status: 'Available' }, 'PUT');
    const returned = await ok(nurse, `/patients/${maya}/details/location`, { value: recordOf(initial).patient.location }, 'PUT');
    assert.equal(returned.bedStatuses['icu-1'], 'Cleaning');
    await ok(lead, '/beds/icu-1', { status: 'Available' }, 'PUT');
    await ok(nurse, `/patients/${leo}/details/location`, { value: { setting: 'Inpatient', ward: 'ICU', bed: '1' } }, 'PUT');
    data = await ok(nurse, `/icu/${leo}/monitor-link`, { ...link, wristband: leo, expectedVersion: unlinked.version });
    data = await ok(nurse, `/icu/${leo}/monitor`, {});
    assert.ok(recordOf(data, leo).vitals.some(row => row.source === binding.deviceLabel));
    assert.ok(recordOf(data, leo).vitals.every(row => !firstIds.includes(row.id)), 'The prior patient readings never move to the next bed occupant');
    assert.equal(data.orIcu.icu.filter(row => row.kind === 'monitor' && row.patientId === maya).length, 1);
    assert.equal(data.orIcu.icu.filter(row => row.kind === 'monitor' && row.patientId === leo).length, 1);
  } finally { await app.close(); }
});

test('TISS corrections replace the stable daily billing row with an explicit editable demo mapping', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    await ok(nurse, `/patients/${maya}/details/careProfile`, { value: 'Intensive care' }, 'PUT');
    let data = await ok(nurse, `/icu/${maya}/tiss`, { date: '2026-12-04', items: ['t4-2', 't4-16', 't3-7', 't3-17', 't1-1'] });
    const rows = data => serviceRows(recordOf(data), 'current', { config: data.admin.config, icu: data.orIcu.icu }).filter(row => row.scoreId);
    const before = rows(data); assert.equal(before.length, 1); assert.equal(before[0].scoreTotal, 15); assert.deepEqual(before[0].codes, ['DEMOTISS2']);
    assert.equal((await nurse(`/icu/${maya}/tiss`, 'POST', { date: '2026-12-04', items: [] })).status, 400, 'Missing input is refused');
    data = await ok(nurse, `/icu/${maya}/tiss`, { date: '2026-12-04', items: ['t1-1'] });
    const after = rows(data); assert.equal(after.length, 1); assert.equal(after[0].id, before[0].id); assert.equal(after[0].scoreTotal, 1); assert.deepEqual(after[0].codes, ['DEMOTISS1']);
    const config = structuredClone(data.admin.config); config.services.find(service => service.id === 'tiss-I').codes = 'HOSP123';
    assert.deepEqual(serviceRows(recordOf(data), 'current', { config, icu: data.orIcu.icu }).find(row => row.scoreId).codes, ['HOSP123']);
  } finally { await app.close(); }
});


test('nursing discharge exchange contains the compiled clinical plan and saved nursing note', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    await ok(nurse, '/notes', { patientId: maya, encounterId: 'current', kind: 'nursing', body: 'Discharge instructions: wound review in two days.' });
    const data = await ok(nurse, '/interop/exchange', { patientId: maya, encounterId: 'current', type: 'tis-document', input: { documentType: 'nursing-epicrisis' }, clientRef: 'nursing-summary-test' });
    const message = data.interop.messages.find(row => row.clientRef === 'nursing-summary-test');
    assert.equal(message.status, 'Accepted');
    const detail = (await nurse(`/interface-messages/${message.id}`)).data;
    const summary = JSON.parse(detail.request).nursingSummary;
    assert.ok(summary.sections.some(section => section.lines.length));
    assert.ok(summary.notes.some(note => note.body.includes('wound review in two days')));
  } finally { await app.close(); }
});
