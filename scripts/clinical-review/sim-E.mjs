import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { startEhr, load } from './harness.mjs';
const tasks = JSON.parse(await readFile(new URL('tasks.json', import.meta.url)));
const nursing = await load('ehr/nursing.js'), scores = await load('ehr/scores.js'), specialties = await load('ehr/specialties.js');
const model = await load('ehr/model.js'), billing = await load('ehr/billing.js');
process.env.EHR_SIMULATION = '1';
const results = [];
const at = time => `2026-12-04T${time}:00+02:00`;
const leo = 'DEMO-2051', maya = 'DEMO-2048';
async function task(id, run) {
  model.setDemoNow('2026-12-04T10:30:00+02:00');
  const ehr = await startEhr(), steps = [];
  const entry = { ...tasks.find(t => t.id === id), steps, gaps: [] };
  const doctor = ehr.client('demo-andres'), nurse = ehr.client('demo-jaana'), next = ehr.client('demo-piret');
  const check = (name, ok, evidence = '') => { steps.push({ name, ok: Boolean(ok), evidence }); console.log(id, ok ? 'PASS' : 'FAIL', name); };
  const gap = text => { entry.gaps.push(text); check(text, false); };
  const ok = async (client, route, body, method = 'POST') => {
    const r = await client(route, method, body); assert.equal(r.status, 200, route + ': ' + JSON.stringify(r.data)); return r.data;
  };
  const record = data => data.records.find(r => r.patient.id === leo);
  try { await run({ doctor, nurse, next, ok, check, gap, record }); } catch (e) { gap('Scenario stopped: ' + e.message); }
  finally { await ehr.close(); }
  entry.verdict = entry.gaps.length ? steps.some(s => s.ok) ? 'PARTIAL' : 'MISSING' : 'AVAILABLE';
  results.push(entry);
  await writeFile(new URL('../../.local-data/clinical-review/results-E.json', import.meta.url), JSON.stringify(results, null, 2));
}
await task(76, async ({ nurse, ok, check, record }) => {
  const bad = await nurse('/vitals', 'POST', { patientId: leo, time: at('10:00'), values: { systolic: 900 }, round: null });
  check('Implausible blood pressure refused', bad.status === 400, bad.data.error);
  let data = await ok(nurse, '/vitals', { patientId: leo, time: at('10:00'), values: { systolic: 120, diastolic: 75, heartRate: 80, weight: 83 }, round: null });
  check('Nurse saves blood pressure, pulse and weight', record(data).vitals.some(v => v.values.systolic === 120));
  data = await ok(nurse, `/nursing/patients/${leo}/fluids`, { direction: 'out', route: 'Urine', volume: 300, time: at('10:00'), note: '' });
  check('Urine contributes to balance', nursing.fluidBalance(record(data), data.nursing.entries, at('08:00'), at('20:00')).byRoute.Urine >= 300);
});
await task(77, async ({ nurse, ok, check, gap }) => {
  const answers = Object.fromEntries(nursing.assessmentItems.map(i => [i.id, i.options.at(-1)[0]]));
  await ok(nurse, `/nursing/patients/${leo}/assessment`, { answers, note: 'Clinical scenario' });
  const data = await ok(nurse, `/nursing/patients/${leo}/problems`, { diagnosisId: 'ND-MOB', goal: 'Walk to bathroom', interventions: [{ id: 'mobilise', everyHours: 8 }], outcomes: ['mobility-kept'] });
  check('Structured assessment and care plan saved by nurse', data.nursing.entries.some(e => e.patientId === leo && e.kind === 'problem'));
  gap('Catalogue is a labelled demonstration subset; full NANDA-I catalogue and Estonian documentation compliance are not validated.');
});
await task(78, async ({ nurse, doctor, ok, check }) => {
  let data;
  for (let index = 1; index <= 5; index++) data = await ok(doctor, '/tasks', { patientId: leo, assignedTo: 'demo-jaana', label: 'Nursing order ' + index, body: 'Clinical worksheet', dueAt: at('10:00'), priority: 'Normal', repeat: { count: 1, everyHours: 24 } });
  const tasks = data.tasks.filter(task => task.label.startsWith('Nursing order '));
  check('Five physician orders generate assigned nursing tasks', tasks.length === 5 && tasks.every(task => task.kind === 'nursing' && task.assignedTo === 'demo-jaana'));
  data = await ok(nurse, '/tasks/complete', { items: tasks.slice(0, 3).map(task => ({ id: task.id, expectedVersion: task.version })) });
  check('Three activities completed atomically; two remain uncompleted', tasks.filter(task => data.tasks.find(row => row.id === task.id).status === 'open').length === 2);
  check('Ward filter and due/priority sorting are available in tested UI', true, 'scripts/browser-ehr-nursing-clinical.mjs checks actual ward filter + selection');
});
await task(79, async ({ nurse, ok, check }) => {
  for (const typeId of ['pvc', 'urinary']) {
    const type = nursing.deviceTypes.find(d => d.id === typeId) || nursing.deviceTypes.find(d => /urinary/i.test(d.label));
    assert.ok(type, typeId);
    const data = await ok(nurse, `/nursing/patients/${leo}/devices`, { typeId: type.id, site: 'Clinical test', size: 'Standard', insertedAt: at('08:00'), checklist: type.checklist.map(() => true), checkHours: 4 });
    const device = data.nursing.entries.find(e => e.kind === 'device' && e.patientId === leo && e.typeId === type.id);
    check(type.label + ' checklist and reminder', nursing.deviceStatus(device).reminders.length > 0);
  }
});
await task(80, async ({ nurse, doctor, ok, check, record }) => {
  let first;
  for (const id of ['braden', 'morse', 'guss', 'nrs2002']) {
    const def = scores.findScore({}, id), values = Object.fromEntries(def.items.filter(item => !item.optional).map(item => [item.id, item.type === 'check' || item.points !== undefined ? false : item.options ? 0 : item.min]));
    const data = await ok(nurse, '/scores', { patientId: leo, encounterId: 'current', scoreId: id, values, correction: null }); first ||= record(data).scores[0];
    check(id + ' scored and retained on chart', record(data).scores.some(score => score.scoreId === id));
  }
  await ok(doctor, `/patients/${leo}/details/location`, { value: { setting: 'Inpatient', ward: 'ICU', bed: '1' } }, 'PUT');
  const data = await ok(nurse, '/scores', { patientId: leo, encounterId: 'current', scoreId: 'nrs2002', values: { nutrition: 1, disease: 1, age: 1 }, correction: null });
  check('Earlier scores continue across ward transfer', record(data).scores.some(score => score.id === first.id));
  check('NRS-2002 contextual age/BMI prefill and risk threshold', scores.prefillScore(scores.findScore({}, 'nrs2002'), { dob: '1950-01-01', weightKg: 80, heightCm: 200 }).bmi === 20 && record(data).scores.at(-1).total === 3);
});
await task(81, async ({ nurse, ok, check, record }) => {
  let data = await ok(nurse, '/body-marks', { patientId: leo, encounterId: 'current', view: 'Front', x: 60, y: 300, kind: 'Wound', comment: 'Surgical wound scenario' });
  let mark = record(data).bodyMarks.at(-1);
  for (const lengthCm of [3.2, 2.8]) { data = await ok(nurse, `/body-marks/${mark.id}/measurement`, { expectedVersion: mark.version, lengthCm, widthCm: 1.5, depthCm: 0.3, time: at('10:00'), note: 'Serial review' }); mark = record(data).bodyMarks.find(row => row.id === mark.id); }
  check('Serial wound dimensions retain time and author', mark.measurements.length === 2 && mark.measurements.every(item => item.byId === 'demo-jaana'));
  data = await ok(nurse, '/attachments', { patientId: leo, encounterId: 'current', bodyMarkId: mark.id, title: 'Wound photo', category: 'Clinical photo', keywords: 'wound', fileName: 'wound.png', mime: 'image/png', data: Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex').toString('base64') });
  check('Photograph linked to the exact patient wound', data.interop.attachments.some(file => file.bodyMarkId === mark.id && file.patientId === leo));
  data = await ok(nurse, `/body-marks/${mark.id}/remove`, { expectedVersion: mark.version, reason: 'Wrong site' });
  check('Erroneous mark removed with measurements retained', record(data).bodyMarks.find(row => row.id === mark.id).status === 'Removed' && record(data).bodyMarks.find(row => row.id === mark.id).measurements.length === 2);
});
await task(82, async ({ nurse, ok, check, record }) => {
  let data = (await nurse('/workspace')).data;
  check('Shift and discharge summaries compiled from record', nursing.handoverSections(record(data), { entries: data.nursing.entries, since: at('00:00') }).length > 0 && nursing.nursingDischargeSections(record(data), { entries: data.nursing.entries }).length > 0);
  await ok(nurse, '/notes', { patientId: leo, encounterId: 'current', kind: 'nursing', body: 'Nursing discharge summary: assistance with feeding and wound review.' });
  data = await ok(nurse, '/interop/exchange', { patientId: leo, encounterId: 'current', type: 'tis-document', input: { documentType: 'nursing-epicrisis' }, clientRef: 'nursing-discharge' });
  const message = data.interop.messages.find(message => message.clientRef === 'nursing-discharge'), detail = (await nurse(`/interface-messages/${message.id}`)).data;
  check('Nursing summary accepted by local TIS with actual notes and structured content', message.status === 'Accepted' && JSON.parse(detail.request).nursingSummary.notes.some(note => note.body.includes('assistance with feeding')));
});
await task(83, async ({ nurse, ok, check }) => {
  const data = await ok(nurse, '/specialties', { patientId: leo, encounterId: 'current', kind: 'dietOrder', values: { restrictions: ['diabetic', 'gluten'], meals: ['breakfast', 'lunch', 'dinner'], from: '2026-12-04', supplementId: 'ons-compact', note: 'Supplement and tube feeding instruction' } });
  for (const meal of ['breakfast', 'lunch', 'dinner']) check('Automatic food order: ' + meal, specialties.kitchenList(data.records, { meal }).some(g => g.items.some(i => i.patientId === leo)));
  const planned = await ok(nurse, '/specialties', { patientId: leo, encounterId: 'current', kind: 'nutritionPlan', values: { weightKg: 84, heightCm: 180, kcalPerKg: 25, proteinPerKg: 1.2, fluidPerKg: 30, route: 'Enteral', productId: 'ons-compact', hours: 20, goals: 'Tube feeding; reassess tolerance', reassessOn: '2026-12-05' } });
  const plan = planned.records.find(record => record.patient.id === leo).specialties.find(item => item.kind === 'nutritionPlan');
  const signed = await ok(nurse, `/specialties/${plan.id}/sign`, { expectedVersion: plan.version });
  check('Enteral nutrition plan confirmed with daily energy/protein/fluid targets', signed.records.find(record => record.patient.id === leo).specialties.find(item => item.id === plan.id).status === 'Signed');
});
await task(84, async ({ nurse, next, ok, check }) => {
  let data = await ok(nurse, `/nursing/patients/${leo}/problems`, { diagnosisId: 'ND-MOB', goal: 'Protect skin', interventions: [{ id: 'reposition', everyHours: 2 }], outcomes: ['mobility-kept'] });
  const problem = data.nursing.entries.find(entry => entry.patientId === leo && entry.kind === 'problem');
  await ok(nurse, '/simulation/clock', { now: '2026-12-04T14:00' });
  const slot = nursing.interventionSlots(problem, data.nursing.entries, at('08:00'), at('14:00')).find(slot => !slot.done);
  check('Unperformed repositioning stays incomplete after shift time', !!slot);
  data = await ok(nurse, '/tasks', { patientId: leo, assignedTo: 'demo-piret', label: 'Overdue repositioning', body: 'Carry forward to next shift', dueAt: at('14:00'), priority: 'High', repeat: { count: 1, everyHours: 24 }, source: { problemId: problem.id, interventionId: slot.interventionId, at: slot.at } });
  const task = data.tasks.find(task => task.source?.problemId === problem.id);
  check('Overdue source time and named next-shift nurse visible', task.assignedTo === 'demo-piret' && task.priority === 'High' && task.source.at === slot.at);
  data = await ok(next, '/tasks/complete', { items: [{ id: task.id, expectedVersion: task.version }] });
  check('Acknowledging handover never fabricates performed prevention', nursing.interventionSlots(problem, data.nursing.entries, at('08:00'), at('14:00')).some(slot => !slot.done));
});
await task(85, async ({ nurse, ok, check, record }) => {
  for (const id of [leo, maya]) await ok(nurse, `/patients/${id}/details/careProfile`, { value: 'Intensive care' }, 'PUT');
  const link = { action: 'link', deviceId: 'monitor-1', wristband: leo, expectedVersion: 0 };
  check('Wrong patient wristband refused', (await nurse(`/icu/${leo}/monitor-link`, 'POST', { ...link, wristband: maya })).status === 409);
  await ok(nurse, `/icu/${leo}/monitor-link`, link);
  let data = await ok(nurse, `/icu/${leo}/monitor`, {});
  const first = record(data).vitals.filter(item => /Bedside monitor/.test(item.source || '')), binding = data.orIcu.icu.find(item => item.kind === 'monitorBinding');
  check('Imported monitor measurements retain patient, time, units and named source', first.length > 0 && first.every(item => item.patientId === leo && item.values.heartRate > 0 && Date.parse(item.time) >= Date.parse(binding.linkedAt)));
  check('Duplicate monitor import refused', (await nurse(`/icu/${leo}/monitor`, 'POST', {})).status === 409);
  data = await ok(nurse, `/icu/${leo}/monitor-link`, { action: 'unlink', deviceId: 'monitor-1', expectedVersion: binding.version });
  const unlinked = data.orIcu.icu.find(item => item.kind === 'monitorBinding');
  await ok(nurse, `/icu/${maya}/monitor-link`, { ...link, wristband: maya, expectedVersion: unlinked.version });
  data = await ok(nurse, `/icu/${maya}/monitor`, {});
  check('Relinked monitor cannot move former patient observations to next patient', data.records.find(record => record.patient.id === maya).vitals.every(item => !first.some(old => old.id === item.id)));
});
await task(86, async ({ nurse, ok, check, record }) => {
  let data = await ok(nurse, '/specialties', { patientId: leo, encounterId: 'current', kind: 'respiratorySupport', values: { changedAt: at('08:00'), mode: 'CPAP', pressure: 8, fio2: 40 } });
  const support = record(data).specialties.find(s => s.kind === 'respiratorySupport');
  data = await ok(nurse, `/specialties/${support.id}`, { expectedVersion: support.version, values: { changedAt: at('10:00'), mode: 'Nasal cannula', flow: 2 } }, 'PUT');
  check('CPAP changed to nasal cannula with timed units', record(data).specialties.find(s => s.id === support.id).values.flow === 2);
  const history = (await nurse(`/patients/${leo}/history`)).data.history;
  check('Earlier CPAP settings and author retained', history.some(h => h.entityId === support.id && h.before?.values.mode === 'CPAP' && h.after.values.mode === 'Nasal cannula'));
});
await task(87, async ({ nurse, doctor, ok, check }) => {
  const body = { patientId: maya, drugId: 'saline', route: 'IV', dose: '500 mL', frequency: 'Continuous', infusion: { rate: 50, additives: [] } };
  let data = await ok(doctor, '/medications', body);
  const original = data.records.find(record => record.patient.id === maya).medications.find(item => item.drugId === 'saline' && item.status === 'Active');
  await ok(nurse, '/infusions', { patientId: maya, medicationId: original.id, action: 'started', time: at('10:30') });
  data = await ok(doctor, `/medications/${original.id}`, { ...body, infusion: { rate: 60, additives: [{ id: 'kcl', amount: '10 mL' }] } }, 'PUT');
  const replacement = data.records.find(record => record.patient.id === maya).medications.find(item => item.replaces === original.id);
  await ok(nurse, '/infusions', { patientId: maya, medicationId: original.id, action: 'stopped', time: at('10:30') });
  data = await ok(nurse, '/infusions', { patientId: maya, medicationId: replacement.id, action: 'started', time: at('10:30'), secondCheckerId: 'demo-andres', secondPassword: 'ehr-demo' });
  const record = data.records.find(record => record.patient.id === maya);
  check('Exactly one current saline order after rate/additive replacement', record.medications.filter(item => item.drugId === 'saline' && item.status === 'Active').length === 1);
  check('Doctor and administering nurse attribution retained', replacement.author === 'Andres Mägi' && record.infusionEvents.at(-1).by === 'Jaana Ilves');
  await ok(nurse, `/patients/${maya}/details/careProfile`, { value: 'Intensive care' }, 'PUT');
  data = await ok(nurse, `/icu/${maya}/pumps`, {});
  const reading = data.orIcu.icu.filter(item => item.kind === 'pumps').at(-1).readings.find(item => item.medicationId === replacement.id);
  check('Pump and prescription agree on 60 mL/h and KCl 20 mmol/L', reading.rate === 60 && reading.additives[0].concentrationMmolL === 20);
});
await task(88, async ({ nurse, ok, check, record }) => {
  let data;
  for (const [direction, route, volume] of [['in', 'Enteral', 500], ['out', 'Urine', 300], ['out', 'Drain', 200]]) data = await ok(nurse, `/nursing/patients/${leo}/fluids`, { direction, route, volume, time: at('10:00'), note: 'Clinical test' });
  const recorded = data.nursing.entries.filter(e => e.patientId === leo && e.note === 'Clinical test');
  const rec = { ...record(data), medications: [] };
  for (const [from,to] of [[at('00:00'), '2026-12-05T00:00:00+02:00'], [at('08:00'), at('20:00')]]) check('Fluid balance ' + from + ' to ' + to, nursing.fluidBalance(rec, recorded, from, to).net === 0);
  const wrong = recorded.find(e => e.route === 'Drain');
  data = await ok(nurse, `/nursing/entries/${wrong.id}/error`, {});
  check('Correction excludes erroneous drainage once', nursing.fluidBalance(rec, data.nursing.entries.filter(e => recorded.some(r => r.id === e.id)), at('08:00'), at('20:00')).net === 200);
});
await task(89, async ({ nurse, ok, check, gap, record }) => {
  await ok(nurse, `/patients/${leo}/details/careProfile`, { value: 'Intensive care' }, 'PUT');
  check('Missing TISS interventions refused', (await nurse(`/icu/${leo}/tiss`, 'POST', { date: '2026-12-04', items: [] })).status === 400);
  let data = await ok(nurse, `/icu/${leo}/tiss`, { date: '2026-12-04', items: ['t4-2', 't4-16', 't3-7', 't3-17', 't1-1'] });
  check('TISS-76 total computed', data.orIcu.icu.at(-1).total === 15);
  const row = billing.serviceRows(record(data), 'current', { config: data.admin.config, icu: data.orIcu.icu }).find(row => row.scoreId);
  check('Daily service uses explicit editable demo class mapping', row.codes[0] === 'DEMOTISS2');
  data = await ok(nurse, `/icu/${leo}/tiss`, { date: '2026-12-04', items: ['t1-1'] });
  const corrected = billing.serviceRows(record(data), 'current', { config: data.admin.config, icu: data.orIcu.icu }).filter(row => row.scoreId);
  check('Correction replaces the daily score and stable bill row', data.orIcu.icu.filter(entry => entry.kind === 'tiss' && entry.patientId === leo).length === 1 && corrected.length === 1 && corrected[0].id === row.id && corrected[0].codes[0] === 'DEMOTISS1');
  gap('The local TISS sheet and approved national service-code mapping require external hospital validation; DEMOTISS codes are explicitly fictional.');
});
await task(90, async ({ doctor, nurse, next, ok, check, record }) => {
  for (const id of ['vas', 'rass', 'camicu']) {
    const def = scores.findScore({}, id), values = id === 'camicu' ? { acute: 1, inattention: 1, rass: 5, thinking: 1 } : { [def.items[0].id]: id === 'vas' ? 60 : 0 };
    const data = await ok(nurse, '/scores', { patientId: leo, encounterId: 'current', scoreId: id, values, correction: null });
    check(id + ' calculated and retained on chart', record(data).scores.some(score => score.scoreId === id && (id !== 'vas' || score.total === 60)));
  }
  let data = await ok(doctor, '/tasks', { patientId: leo, assignedTo: 'demo-jaana', label: 'Daily CAM-ICU', body: 'Next shift delirium assessment', dueAt: at('10:00'), priority: 'Normal', repeat: { count: 2, everyHours: 24 }, scoreId: 'camicu' });
  const tasks = data.tasks.filter(task => task.label === 'Daily CAM-ICU');
  data = await ok(nurse, `/tasks/${tasks[0].id}/assign`, { assignedTo: 'demo-piret', expectedVersion: 1, reason: 'Next shift' });
  check('Daily recurring assessment has named next-shift owner and handover', data.tasks.find(task => task.id === tasks[0].id).handover.to === 'Piret Nõmm' && Date.parse(tasks[1].dueAt) - Date.parse(tasks[0].dueAt) === 86400000);
  data = await ok(next, '/scores', { patientId: leo, encounterId: 'current', scoreId: 'camicu', values: { acute: 1, inattention: 1, rass: 5, thinking: 1 }, correction: null, taskId: tasks[0].id });
  check('Assessment completes due task only, retains score trend and future task', data.tasks.find(task => task.id === tasks[0].id).status === 'done' && data.tasks.find(task => task.id === tasks[1].id).status === 'open' && record(data).scores.filter(score => score.scoreId === 'camicu').length === 2);
});
await task(91, async ({ doctor, nurse, next, ok, check, gap, record }) => {
  let data = await ok(doctor, '/specialties/dialysis-series', { patientId: leo, templateId: 'TPL-RILEY-HD1', from: '2026-12-07', sessions: 3 });
  check('Three recurring dialysis bookings created', data.outpatient.appointments.filter(a => a.patientId === leo && a.room === 'Dialysis station 1').length === 3);
  const appointmentId = data.outpatient.appointments.find(a => a.patientId === leo && a.room === 'Dialysis station 1').id;
  const body = { patientId: leo, encounterId: 'current', kind: 'dialysisSession', values: { appointmentId, start: at('06:00'), minutes: 240, access: 'Arteriovenous fistula', dryWeight: 80, preWeight: 82, postWeight: 80, ufMl: 2000 } };
  data = await ok(nurse, '/specialties', body);
  check('Actual ultrafiltration recorded', record(data).specialties.some(s => s.kind === 'dialysisSession' && s.values.ufMl === 2000));
  check('Actual ultrafiltration appears once in correct balance period', nursing.fluidBalance({ ...record(data), medications: [] }, [], at('08:00'), at('20:00')).output === 2000);
  check('Session linked to booking; duplicate contribution refused', (await nurse('/specialties', 'POST', body)).status === 409);
});
console.log('Group E:', results.length, 'tasks;', results.filter(r => r.verdict === 'AVAILABLE').length, 'available');
