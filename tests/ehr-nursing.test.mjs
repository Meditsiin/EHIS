import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords, draftVitals, demoNow, observationRounds, activeObservationPlan, overdueObservations } from '../ehr/model.js';
import { settingError } from '../ehr/settings.js';
import { flagsFor, mtsDemoPresentations, triageSystems } from '../ehr/emergency.js';
import { checkCatalogue, checkFields, seedConfig } from '../ehr/or-icu.js';
import {
  suggestDiagnoses, suggestInterventions, suggestOutcomes, checkProblem, checkAssessment, interventionSlots, interventionStatistics, deviceStatus, checkDevice, deviceTypes,
  fluidBalance, balanceDay, hourlyBalance, checkFluid, seedNursingEntries, seedNursingConfig, configuredVitalSigns, checkNursingConfig, flowsheetWindow, rowPoints, handoverSections,
  nursingDischargeSections, deviceUse, nursingDiagnoses, nursingInterventions, assessmentItems, interventionById, observationTargetsValue, targetVitalSigns,
} from '../ehr/nursing.js';
import { news2Alert, akiAlert, sepsisScreen } from '../ehr/deterioration.js';

test('overdue rounds use each Tallinn date once and ignore readings after the clinical clock', () => {
  const record = { patient: { location: { setting: 'Inpatient' }, observationTimes: [{ time: '08:00' }, { time: '16:00' }] } };
  assert.deepEqual(overdueObservations(record, '2026-10-25T23:30:00+02:00'), { count: 2, since: '2026-10-25T06:00:00.000Z' });
  assert.deepEqual(overdueObservations(record, '2026-03-30T00:30:00+03:00'), { count: 2, since: '2026-03-29T05:00:00.000Z' });
  record.vitals = [{ time: '2026-12-04T11:00:00+02:00', round: '2026-12-04T08:00:00+02:00', values: { heartRate: 80 } }];
  assert.equal(overdueObservations(record, '2026-12-04T10:30:00+02:00').count, 2);
  assert.equal(overdueObservations(record, '2026-12-04T11:00:00+02:00'), null);
});

const maya = 'DEMO-2048', leo = 'DEMO-2051';
const local = clock => new Date(`2026-12-04T${clock}:00+02:00`).toISOString();

test('the demo catalogue suggests diagnoses from the assessment, interventions from diagnoses and outcomes from interventions', () => {
  assert.ok(nursingDiagnoses.every(item => item.interventions.every(id => nursingInterventions.some(entry => entry.id === id))), 'Every suggested intervention exists');
  assert.deepEqual(suggestDiagnoses({ mobility: 'bed', pain: 'severe' }), ['ND-MOB', 'ND-PRS', 'ND-PAI']);
  assert.deepEqual(suggestDiagnoses({ mobility: 'independent' }), []);
  assert.deepEqual(suggestInterventions(['ND-PAI', 'ND-MOB']), ['pain-check', 'comfort', 'mobilise', 'reposition']);
  assert.deepEqual(suggestOutcomes(['pain-check', 'comfort', 'reposition']), ['pain-controlled', 'skin-intact']);
  const answers = Object.fromEntries(assessmentItems.map(item => [item.id, item.options[0][0]]));
  assert.deepEqual(checkAssessment({ answers, note: '' }).answers, answers);
  assert.deepEqual(checkAssessment({ answers: { mobility: 'bed' } }).answers, { mobility: 'bed' }, 'a partial assessment is saved; the rest reads as not assessed');
  assert.throws(() => checkAssessment({ answers: {} }), /at least one assessment question/);
  // SIM13 1N5: a set-back assessment time within 24 hours is kept; a future one is refused.
  assert.equal(checkAssessment({ answers: { aids: 'glasses' }, time: local('09:00') }).time, new Date(local('09:00')).toISOString());
  assert.throws(() => checkAssessment({ answers: { aids: 'glasses' }, time: new Date(Date.parse(demoNow) + 3600000).toISOString() }), /cannot be in the future/, 'SIM14 1M5');
  assert.throws(() => checkAssessment({ answers: { ...answers, mobility: 'flying' } }), /listed options/);
  const problem = { diagnosisId: 'ND-PAI', goal: '', interventions: [{ id: 'pain-check', everyHours: 4 }], outcomes: ['pain-controlled'] };
  assert.equal(checkProblem(problem).diagnosisId, 'ND-PAI');
  assert.throws(() => checkProblem(problem, [{ diagnosisId: 'ND-PAI', status: 'Active' }]), /already on the care plan/);
  assert.throws(() => checkProblem({ ...problem, interventions: [{ id: 'pain-check', everyHours: 5 }] }), /how often/);
  assert.throws(() => checkProblem({ ...problem, outcomes: [] }), /expected outcome/);
});

test('planned interventions become slots, done when performed within half an interval, and give completion statistics', () => {
  const problem = { id: 'P', kind: 'problem', patientId: maya, startedAt: local('02:00'), status: 'Active', interventions: [{ id: 'pain-check', everyHours: 4 }] };
  const done = { kind: 'intervention', problemId: 'P', interventionId: 'pain-check', time: local('05:30'), status: 'Recorded' };
  const slots = interventionSlots(problem, [problem, done], local('00:00'), local('23:59'));
  assert.deepEqual(slots.map(slot => [slot.at, slot.done]), [[local('02:00'), false], [local('06:00'), true], [local('10:00'), false], [local('14:00'), false], [local('18:00'), false], [local('22:00'), false]]);
  assert.deepEqual(interventionStatistics([problem, done], [maya], local('00:00'), demoNow), { planned: 3, performed: 1, rate: 33 });
  assert.deepEqual(interventionStatistics([problem, { ...done, status: 'Entered in error' }], [maya], local('00:00'), demoNow).performed, 0);
});

test('devices need the safety checklist and raise check, change and still-needed reminders', () => {
  const pvc = deviceTypes.find(item => item.id === 'pvc');
  assert.throws(() => checkDevice({ typeId: 'pvc', site: 'Left arm', size: '', insertedAt: local('09:00'), checklist: [true, true, true, false, true] }), /safety checklist/);
  assert.throws(() => checkDevice({ typeId: 'pvc', site: 'Left arm', insertedAt: local('11:00'), checklist: pvc.checklist.map(() => true), checkHours: 8 }), /cannot be in the future/, 'SIM14 1M5');
  assert.equal(checkDevice({ typeId: 'pvc', site: 'Left arm', insertedAt: local('09:00'), checklist: pvc.checklist.map(() => true), checkHours: 8 }).typeId, 'pvc');
  assert.deepEqual(checkDevice({ typeId: 'pvc', site: 'Left arm', insertedAt: local('09:00'), checklist: [true, true, 'na', true, true], checkHours: 8 }).checklistNotApplicable, [pvc.checklist[2]], 'a step marked not applicable is recorded');
  const [mayaCannula, leoCatheter] = seedNursingEntries.filter(item => item.kind === 'device');
  const cannula = deviceStatus(mayaCannula);
  assert.equal(cannula.days.toFixed(2), '2.08');
  assert.deepEqual(cannula.due.map(item => item.kind), ['check'], 'Checked at 02:15, next check 10:15');
  assert.equal(cannula.reminders.find(item => item.kind === 'change').at, local('08:40').replace('04T', '06T'), 'Maximum dwell 96 hours');
  const device = { typeId: 'pvc', site: 'Left arm', insertedAt: local('09:00'), checklist: pvc.checklist.map(() => true), checkHours: 8 };
  assert.equal(checkDevice(device).changeHours, 96, 'the type gives the default change interval');
  assert.equal(deviceStatus({ ...mayaCannula, changeHours: 72 }).reminders.find(item => item.kind === 'change').at, local('08:40').replace('04T', '05T'), 'a per-device interval replaces it');
  assert.equal(deviceStatus({ ...mayaCannula, changeHours: null }).reminders.some(item => item.kind === 'change'), false);
  assert.throws(() => checkDevice({ ...device, changeHours: 91 * 24 }), /90 days/);
  const plan = checkProblem({ diagnosisId: 'text:Fear of falling at night', goal: '', interventions: [{ id: 'text:Night light on', everyHours: 8 }], outcomes: ['skin-intact'] });
  assert.deepEqual([plan.diagnosisId, interventionById(plan.interventions[0].id).label], ['text:Fear of falling at night', 'Night light on'], 'free text when the catalogue has no match');
  assert.deepEqual(deviceStatus(leoCatheter).due.map(item => item.kind), ['check', 'review'], 'Never reviewed since insertion');
  assert.deepEqual(deviceStatus({ ...mayaCannula, removedAt: local('09:00') }).reminders, []);
  const usage = deviceUse(patientRecords, seedNursingEntries, new Date(Date.parse(demoNow) - 30 * 86400000).toISOString(), demoNow);
  const ward = usage.find(item => item.ward === 'Ward 4B');
  assert.ok(ward.patientDays > 9 && ward.devices.pvc.days > 2 && ward.devices.urinary.per1000 > 0);
  assert.equal(usage.at(-1).ward, 'All wards');
  assert.equal(usage.at(-1).devices.pvc.days, ward.devices.pvc.days);
});

test('fluid balance adds intake, output and pump volumes per shift and per 24 hours from the configured start', () => {
  const day = balanceDay('07:00');
  assert.deepEqual([day.from, day.to], [local('07:00'), '2026-12-05T05:00:00.000Z']);
  assert.deepEqual(day.shifts.map(item => item.from), [local('07:00'), local('15:00'), local('23:00')]);
  assert.deepEqual(Object.values(day.dayTime), [new Date(local('08:00')).toISOString(), new Date(local('20:00')).toISOString()], 'the 12-hour day time defaults to 08:00–20:00');
  assert.equal(balanceDay('07:00', local('06:00')).date, '2026-12-03', 'Before the start time the balance day began yesterday');
  const record = { ...patientRecords[1], infusionEvents: [{ id: 'I1', medicationId: 'leo-fluids', action: 'started', rate: 80, time: local('09:40') }] };
  const entries = [
    { kind: 'fluid', patientId: leo, direction: 'in', route: 'Oral', volume: 200, time: local('08:00'), status: 'Recorded' },
    { kind: 'fluid', patientId: leo, direction: 'out', route: 'Urine', volume: 450, time: local('09:00'), status: 'Recorded' },
    { kind: 'fluid', patientId: leo, direction: 'out', route: 'Urine', volume: 999, time: local('09:30'), status: 'Entered in error' },
  ];
  const balance = fluidBalance(record, entries, day.from, demoNow);
  assert.deepEqual(balance, { intake: 267, output: 450, net: -183, byRoute: { Oral: 200, Urine: 450, Infusions: 67 } });
  const hourly = hourlyBalance(record, entries, day.from, demoNow);
  assert.equal(hourly.length, 4);
  assert.deepEqual(hourly.map(item => item.running), [0, 200, -223, -183]);
  assert.throws(() => checkFluid({ direction: 'in', route: 'Urine', volume: 100, time: local('09:00') }), /route/);
  assert.throws(() => checkFluid({ direction: 'out', route: 'Urine', volume: 0, time: local('09:00') }), /volume/);
});

test('dialysis removal enters the fluid balance once at completion and follows corrections', () => {
  const session = { kind: 'dialysisSession', status: 'Recorded', values: { start: local('06:00'), minutes: 240, ufMl: 2000 } };
  const record = { patient: { id: 'TEST' }, medications: [], specialties: [session] };
  assert.equal(fluidBalance(record, [], local('06:00'), local('10:00')).output, 0);
  assert.equal(fluidBalance(record, [], local('10:00'), local('20:00')).output, 2000);
  assert.equal(fluidBalance(record, [], local('08:00'), local('20:00')).net, -2000);
  session.values.ufMl = 1500;
  assert.equal(fluidBalance(record, [], local('08:00'), local('20:00')).output, 1500);
  session.status = 'Entered in error';
  assert.equal(fluidBalance(record, [], local('08:00'), local('20:00')).output, 0);
});

test('flowsheet rows, limits and windows: configured limits and decimals are enforced on observations', () => {
  const signs = configuredVitalSigns(seedNursingConfig);
  assert.ok(['pain', 'weight'].every(id => signs.some(sign => sign.id === id)));
  const config = checkNursingConfig({ rows: ['heartRate', 'pain'], limits: { heartRate: { min: 30, max: 180, normalLow: 50, normalHigh: 100, decimals: 0 } } });
  assert.equal(config.limits.temperature.max, 43, 'Unchanged signs keep their defaults');
  assert.throws(() => checkNursingConfig({ rows: ['heartRate', 'heartRate'], limits: {} }), /each once/);
  assert.throws(() => checkNursingConfig({ rows: ['heartRate'], limits: { heartRate: { min: 200, max: 100, normalLow: null, normalHigh: null, decimals: 0 } } }), /limits of “Heart rate”/);
  const record = patientRecords[0];
  assert.throws(() => draftVitals(record, { time: local('10:00'), values: { heartRate: 190 } }, configuredVitalSigns(config)), /between 30 and 180/);
  assert.throws(() => draftVitals(record, { time: local('10:00'), values: { heartRate: 72.5 } }, configuredVitalSigns(config)), /at most 0 decimal places/);
  assert.deepEqual(draftVitals(record, { time: local('10:00'), values: { pain: 4, weight: 71.5 } }).values, { pain: 4, weight: 71.5 });
  const window = flowsheetWindow('24h', -1);
  assert.equal(window.columns.length, 12);
  assert.equal(window.to, local('10:30').replace('04T', '03T'));
  assert.equal(flowsheetWindow('encounter', 0, demoNow, record.patient.admission).columns[0], record.patient.admission.replace(':00+02:00', ':00.000Z').replace('08:00', '06:00'));
  const points = rowPoints('heartRate', { record, entries: [], operations: [] }, local('00:00'), demoNow);
  assert.deepEqual(points.map(item => item.value), [84, 78]);
  assert.deepEqual(rowPoints('bp', { record, entries: [], operations: [] }, local('00:00'), demoNow).map(item => item.text), ['132/80', '128/78']);
});

test('observation targets: defaults from the normal ranges, a doctor corrects them per patient, nurses read them (SIM13 3N11)', async () => {
  const sign = (signs, id) => signs.find(item => item.id === id);
  const outside = (signs, id, value) => value < sign(signs, id).normal[0] || value > sign(signs, id).normal[1];
  const defaults = targetVitalSigns(seedNursingConfig, undefined);
  assert.deepEqual([sign(defaults, 'systolic').normal, sign(defaults, 'spo2').normal], [[111, 219], [96, 100]], 'Defaults are the NEWS2 zero-score bands');
  assert.equal(outside(defaults, 'systolic', 165), false);
  const targeted = targetVitalSigns(seedNursingConfig, { systolic: [100, 140], spo2: [88, 92] });
  assert.equal(outside(targeted, 'systolic', 165), true, 'Above the doctor’s target is flagged');
  assert.equal(outside(targeted, 'spo2', 90), false, 'Within a COPD target is not flagged');
  assert.equal(outside(targeted, 'spo2', 97), true);
  assert.deepEqual([sign(targeted, 'systolic').target, sign(targeted, 'heartRate').target], [true, undefined], 'Other observations keep the default');
  for (const value of [[], { weight: [60, 70] }, { systolic: [140, 100] }, { systolic: [100] }, { systolic: [100, '140'] }, { systolic: [10, 140] }, { temperature: [36.05, 37.5] }, { spo2: [88, null] }]) {
    assert.throws(() => observationTargetsValue(value), /target|unsupported/, JSON.stringify(value));
  }
  assert.equal(observationTargetsValue({}), null, 'No targets keeps every default');

  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const put = (request, value) => request(`/patients/${maya}/details/observationTargets`, 'PUT', { value });
    assert.equal((await put(nurse, { systolic: [100, 140] })).status, 403, 'Nurses cannot change targets');
    assert.equal((await put(doctor, { systolic: [140, 100] })).status, 400);
    assert.equal((await put(doctor, { systolic: [100, 140], extra: [1, 2] })).status, 400);
    assert.equal((await put(doctor, { systolic: [100, 140], spo2: [88, 92] })).status, 200);
    const seen = (await nurse('/workspace')).data.records.find(item => item.patient.id === maya).patient.observationTargets;
    assert.deepEqual(seen, { systolic: [100, 140], spo2: [88, 92] }, 'Nurses see the targets');
    const audit = (await doctor(`/admin/audit?patient=${maya}`)).data.entries.find(entry => entry.action === 'observationTargets.updated');
    assert.deepEqual([audit?.userId, audit?.after], ['demo-andres', seen]);
    assert.equal((await put(nurse, null)).status, 403);
    assert.equal((await put(doctor, null)).status, 200, 'Clearing restores the defaults');
  } finally { await app.close(); }
});

test('handover and nursing discharge summaries are compiled from recorded data', () => {
  const record = patientRecords[0];
  const handover = handoverSections(record, { entries: seedNursingEntries, since: local('07:00') });
  assert.deepEqual(handover.map(item => item.id), ['limits', 'doctor', 'observations', 'medications', 'infusions', 'fluids', 'plan', 'devices', 'results', 'notes']);
  const round = { ...record, notes: [...record.notes, { id: 'n-round', kind: 'progress', encounterId: 'current', author: 'Andres Mägi', time: local('09:00'), body: 'Doctor round: start antibiotic', status: 'Signed' }],
    events: [...record.events, { id: 'medication-x', patientId: record.patient.id, encounterId: 'current', time: local('09:05'), type: 'medication', label: 'Prescribed: Amoxicillin', status: 'Done' }, { id: 'omitted-x', patientId: record.patient.id, encounterId: 'current', time: local('09:10'), type: 'medication', label: 'Omitted dose: review the medication', status: 'Done' }] };
  const doctor = handoverSections(round, { entries: seedNursingEntries, since: local('07:00') }).find(item => item.id === 'doctor').lines.map(line => line.params?.text);
  assert.ok(doctor.includes('Doctor round: start antibiotic') && doctor.includes('Prescribed: Amoxicillin') && !doctor.some(text => /Omitted/.test(text)), 'doctor notes and prescription changes, not nurse actions');
  assert.deepEqual(handover.find(item => item.id === 'fluids').lines[0].params, { intake: 250, output: 350, net: -100, byRoute: { Oral: 250, Urine: 350 } });
  // SIM13 1N3: a later glucose-only entry does not replace the latest vital signs and their NEWS2.
  const lastVitals = Math.max(...record.vitals.map(item => Date.parse(item.time)));
  const glucoseOnly = { ...record, vitals: [...record.vitals, { id: 'v-cbg-only', time: new Date(lastVitals + 60000).toISOString(), values: { capillaryGlucose: 7.2 }, status: 'Final' }] };
  const observationLine = value => handoverSections(value, { entries: seedNursingEntries, since: local('07:00') }).find(item => item.id === 'observations').lines[0].params;
  assert.deepEqual(observationLine(glucoseOnly), observationLine(record));
  // SIM13 0E20: no fluid entries reads as not recorded, not as a zero balance.
  assert.deepEqual(handoverSections(record, { entries: [], since: local('07:00') }).find(item => item.id === 'fluids').lines, [{ text: 'Not recorded' }]);
  assert.match(handover.find(item => item.id === 'devices').lines[0].params.due, /Site check/);
  const discharge = nursingDischargeSections(record, { entries: seedNursingEntries });
  assert.equal(discharge.find(item => item.id === 'problems').lines[0].params.diagnosis, 'Pain needing relief');
  assert.equal(discharge.find(item => item.id === 'care').lines[0].params.count, 1);
});

test('emergency characteristics come from settings; the MTS demo set proposes categories; OR fields add date-time and choice types', () => {
  assert.equal(settingError('edExtraFlags', ['VIP', 'Interpreter needed']), null);
  assert.match(settingError('edExtraFlags', ['VIP', 'vip']), /different entries/);
  assert.match(settingError('edExtraFlags', ['A,B']), /separated by commas/);
  assert.deepEqual(flagsFor({ edExtraFlags: ['VIP'] }).at(-1), 'VIP');
  assert.ok(mtsDemoPresentations.every(item => item.discriminators.every(([, level]) => triageSystems[0].levels.some(entry => entry.level === level))));
  const fields = [...seedConfig.fields, { label: 'Side', form: 'Request', type: 'Choice', choices: 'Left; Right' }, { label: 'Last meal', form: 'Request', type: 'Date and time', choices: '' }];
  const saved = checkCatalogue('fields', fields).map((item, index) => ({ id: item.id || `f${index}`, ...item }));
  assert.throws(() => checkCatalogue('fields', [...seedConfig.fields, { label: 'Side', form: 'Request', type: 'Choice', choices: 'Left' }]), /two choices/);
  const config = { fields: saved };
  const side = saved.find(item => item.label === 'Side').id, meal = saved.find(item => item.label === 'Last meal').id;
  assert.deepEqual(checkFields({ [side]: 'Left', [meal]: local('06:00') }, config, 'Request'), { [side]: 'Left', [meal]: local('06:00') });
  assert.throws(() => checkFields({ [side]: 'Up' }, config, 'Request'), /Side/);
  assert.throws(() => checkFields({ [meal]: 'yesterday' }, config, 'Request'), /Last meal/);
});

test('nurses document the nursing process, devices and fluids through the API; students read; administrators configure', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), student = await app.as('demo-kai'), admin = await app.as('demo-andres');
    let workspace = (await nurse('/workspace')).data;
    assert.equal(workspace.nursing.entries.filter(item => item.id.startsWith('NUR-SEED')).length, seedNursingEntries.length);
    assert.ok(workspace.records.find(item => item.patient.id === maya).events.some(event => event.label === 'Device inserted · Peripheral venous cannula'));

    const answers = Object.fromEntries(assessmentItems.map(item => [item.id, item.options.at(-1)[0]]));
    assert.equal((await student(`/nursing/patients/${leo}/assessment`, 'POST', { answers })).status, 403);
    assert.equal((await nurse(`/nursing/patients/${leo}/assessment`, 'POST', { answers, extra: 1 })).status, 400);
    assert.equal((await nurse(`/nursing/patients/${leo}/assessment`, 'POST', { answers, note: 'On admission' })).status, 200);
    const problem = { diagnosisId: 'ND-MOB', goal: 'Walks to the bathroom', interventions: [{ id: 'mobilise', everyHours: 8 }, { id: 'reposition', everyHours: 4 }], outcomes: ['mobility-kept'] };
    assert.equal((await nurse(`/nursing/patients/${leo}/problems`, 'POST', problem)).status, 200);
    assert.equal((await nurse(`/nursing/patients/${leo}/problems`, 'POST', problem)).status, 409, 'Once on the plan');
    workspace = (await nurse('/workspace')).data;
    const planned = workspace.nursing.entries.find(item => item.kind === 'problem' && item.patientId === leo);
    assert.equal((await nurse(`/nursing/patients/${leo}/interventions`, 'POST', { problemId: planned.id, interventionId: 'pain-check', time: local('10:20'), note: '' })).status, 400, 'Not planned for this problem');
    assert.equal((await nurse(`/nursing/patients/${leo}/interventions`, 'POST', { problemId: planned.id, interventionId: 'mobilise', time: local('10:20'), note: 'Walked to the window' })).status, 200);
    assert.equal((await nurse(`/nursing/entries/${planned.id}/evaluate`, 'POST', { rating: 'Partly achieved', note: '', resolve: false, expectedVersion: 7 })).status, 409, 'Version checked');
    assert.equal((await nurse(`/nursing/entries/${planned.id}/evaluate`, 'POST', { rating: 'Achieved', note: 'Walks alone', resolve: true, expectedVersion: 1 })).status, 200);
    assert.equal((await nurse(`/nursing/patients/${leo}/interventions`, 'POST', { problemId: planned.id, interventionId: 'mobilise', time: local('10:25'), note: '' })).status, 409, 'Resolved problems take no more interventions');

    const pvc = deviceTypes.find(item => item.id === 'pvc');
    const device = { typeId: 'pvc', site: 'Right hand', size: '22 G', insertedAt: local('10:00'), checklist: pvc.checklist.map(() => true), checkHours: 12 };
    assert.equal((await nurse(`/nursing/patients/${leo}/devices`, 'POST', { ...device, checklist: [true] })).status, 400);
    assert.equal((await nurse('/nursing/patients/DEMO-2062/devices', 'POST', device)).status, 409, 'Outpatients register only long-term devices');
    const port = deviceTypes.find(item => item.id === 'port');
    assert.equal((await nurse('/patients/DEMO-2062/access', 'POST', { reason: { kind: 'treatment' } })).status, 200);
    assert.equal((await nurse('/nursing/patients/DEMO-2062/devices', 'POST', { ...device, typeId: 'port', site: 'Right chest', size: '', checklist: port.checklist.map(() => true), checkHours: 24 })).status, 200, 'SIM12 0N13: a port is registered at an outpatient visit');
    assert.equal((await nurse(`/nursing/patients/${leo}/devices`, 'POST', device)).status, 200);
    workspace = (await nurse('/workspace')).data;
    const registered = workspace.nursing.entries.find(item => item.kind === 'device' && item.site === 'Right hand');
    assert.equal(registered.ward, 'Ward 4B');
    assert.equal(deviceStatus(registered).reminders[0].at, local('22:00'), 'The ordered check interval replaces the catalogue default');
    assert.equal((await nurse(`/nursing/entries/${registered.id}/check`, 'POST', { time: local('10:10'), stillNeeded: true, note: '', expectedVersion: 1 })).status, 200);
    assert.equal((await nurse(`/nursing/entries/${registered.id}/remove`, 'POST', { time: local('09:00'), reason: 'No longer needed', expectedVersion: 2 })).status, 400, 'Not before insertion');
    assert.equal((await nurse(`/nursing/entries/${registered.id}/remove`, 'POST', { time: local('10:20'), reason: 'No longer needed', expectedVersion: 2 })).status, 200);
    assert.equal((await nurse(`/nursing/entries/${registered.id}/check`, 'POST', { time: local('10:25'), stillNeeded: true, note: '', expectedVersion: 3 })).status, 409, 'Removed');

    assert.equal((await nurse(`/nursing/patients/${leo}/fluids`, 'POST', { direction: 'out', route: 'Urine', volume: 300, time: local('10:00'), note: '' })).status, 200);
    workspace = (await nurse('/workspace')).data;
    const fluid = workspace.nursing.entries.find(item => item.kind === 'fluid' && item.patientId === leo);
    assert.equal((await nurse(`/nursing/entries/${fluid.id}/error`, 'POST', {})).status, 200);
    assert.equal((await nurse(`/nursing/entries/${fluid.id}/error`, 'POST', {})).status, 409);
    assert.equal((await nurse(`/nursing/entries/${registered.id}/error`, 'POST', {})).status, 404, 'Devices are removed, not entered in error');
    const leoRecord = (await nurse('/workspace')).data.records.find(item => item.patient.id === leo);
    assert.ok(['Nursing assessment recorded', 'Care plan · Reduced mobility', 'Nursing intervention · Help to walk or sit out of bed', 'Device removed · Peripheral venous cannula'].every(label => leoRecord.events.some(event => event.label === label)));

    // Flowsheet configuration: administrators only, version-checked, and its limits apply to observations.
    const limits = { heartRate: { min: 30, max: 150, normalLow: 50, normalHigh: 100, decimals: 0 } };
    assert.equal((await nurse('/nursing/config', 'POST', { rows: ['heartRate'], limits, expectedVersion: 0 })).status, 403);
    assert.equal((await admin('/nursing/config', 'POST', { rows: ['heartRate', 'net'], limits, expectedVersion: 0 })).status, 200);
    assert.equal((await admin('/nursing/config', 'POST', { rows: ['heartRate'], limits, expectedVersion: 0 })).status, 409);
    assert.equal((await nurse('/vitals', 'POST', { patientId: leo, time: local('10:15'), round: null, values: { heartRate: 160 } })).status, 400);
    assert.equal((await nurse('/vitals', 'POST', { patientId: leo, time: local('10:15'), round: null, values: { heartRate: 140, pain: 3, weight: 83.4 } })).status, 200);

    // Extra emergency characteristics are set by an administrator and then accepted.
    assert.equal((await admin('/admin/settings/edExtraFlags', 'PUT', { value: ['VIP'] })).status, 200);
    assert.equal((await admin('/admin/settings/edExtraFlags', 'PUT', { value: ['VIP'] })).status, 400, 'No changes');
    assert.equal((await admin('/admin/settings/timelineDirection', 'PUT', { value: 'oldest' })).status, 200);
    const ed = await app.as('demo-toomas');
    assert.equal((await ed('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown man, about 40', sex: 'Male', age: 40 }, expected: false, time: local('10:00'), arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Chest pain', flags: ['VIP'] })).status, 200);

    // Reset removes the recorded entries and keeps the seeded ones and the configuration.
    assert.equal((await admin('/reset', 'POST', { reason: 'Test reset' })).status, 200);
    workspace = (await admin('/workspace')).data;
    assert.deepEqual(workspace.nursing.entries.map(item => item.id), seedNursingEntries.map(item => item.id));
    assert.equal(workspace.nursing.config.version, 1);
  } finally { await app.close(); }
});

test('deterioration rules: NEWS2 trigger, KDIGO creatinine rise and the sepsis screen, with thresholds from settings', () => {
  const sick = { heartRate: 112, systolic: 96, diastolic: 58, respiratoryRate: 24, spo2: 93, temperature: 38.6, oxygen: false, consciousness: 'C' };
  const mild = { heartRate: 95, systolic: 120, diastolic: 70, respiratoryRate: 18, spo2: 96, temperature: 37.2, oxygen: false, consciousness: 'A' };
  assert.ok(news2Alert(sick) && !news2Alert(mild));
  assert.ok(news2Alert({ ...mild, consciousness: 'V' }), 'A single parameter scoring 3 alerts');
  assert.ok(!news2Alert({ ...sick, consciousness: 'A' }, { news2Trigger: 20 }), 'The trigger is a setting');
  const earlier = [{ testId: 'creatinine', value: 72, time: '2026-12-01T08:00:00+02:00' }, { testId: 'creatinine', value: 90, time: '2026-12-03T12:00:00+02:00' }];
  assert.equal(akiAlert(earlier, 110, '2026-12-04T08:00:00+02:00').rise, 20, 'A 1.5× rise over the lowest of 7 days alerts');
  assert.equal(akiAlert(earlier, 100, '2026-12-04T08:00:00+02:00'), null);
  assert.ok(akiAlert([{ testId: 'creatinine', value: 80, time: '2026-12-03T08:00:00+02:00' }], 107, '2026-12-04T08:00:00+02:00'), '+26.5 µmol/L in 48 h alerts');
  const record = { vitals: [{ id: 'OBS-1', time: '2026-12-04T10:15:00+02:00', values: sick }], observations: [{ testId: 'crp', value: 180, time: '2026-12-04T09:00:00+02:00' }], diagnoses: [] };
  assert.deepEqual(sepsisScreen(record).findings, [{ kind: 'crp', value: 180 }]);
  assert.equal(sepsisScreen(record).qsofaScore, 3);
  assert.equal(sepsisScreen({ ...record, observations: [] }), null, 'Vitals alone do not screen positive');
  assert.ok(sepsisScreen({ ...record, observations: [], diagnoses: [{ code: 'N39.0', status: 'Active' }] }), 'A coded infection counts');
});

test('a NEWS2 alert creates work items for the doctor and nurse; the nurse records the escalation', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), doctor = await app.as('demo-andres');
    let response = await nurse('/vitals', 'POST', { patientId: leo, round: null, time: local('10:20'), values: { heartRate: 124, systolic: 88, diastolic: 52, respiratoryRate: 26, spo2: 90, temperature: 38.9, oxygen: true, consciousness: 'C' } });
    assert.equal(response.status, 200);
    const set = response.data.records.find(item => item.patient.id === leo).vitals.at(-1);
    const tasks = response.data.tasks.filter(item => item.vitalsId === set.id);
    assert.ok(tasks.some(item => item.assignedTo === 'demo-jaana') && tasks.some(item => (item.assignedTo || '').startsWith('demo-')) && tasks.length >= 2, 'Doctor and nurse get a work item');
    const own = tasks.find(item => item.assignedTo === 'demo-jaana');
    assert.equal((await nurse(`/tasks/${own.id}/complete`, 'POST', { expectedVersion: 1 })).status, 200, 'The nurse completes her work item');
    assert.equal((await nurse(`/nursing/patients/${leo}/escalation`, 'POST', { vitalsId: set.id, called: 'Medical emergency team (MET)', calledAt: local('10:22'), frequency: 'Weekly' })).status, 400);
    response = await nurse(`/nursing/patients/${leo}/escalation`, 'POST', { vitalsId: set.id, called: 'Medical emergency team (MET)', calledAt: local('10:22'), response: 'MET at the bedside 10:27', actions: 'Oxygen, fluids', frequency: 'Every 15 minutes' });
    assert.equal(response.status, 200);
    assert.equal(response.data.nursing.entries.at(-1).vitalsId, set.id);
    assert.equal((await doctor('/admin/settings/akiRise', 'PUT', { value: 26.55 })).status, 400, 'One decimal place');
    assert.equal((await doctor(`/nursing/patients/${leo}/dismissal`, 'POST', { vitalsId: set.id, alert: 'news2', reason: ' ' })).status, 400, 'A dismissal needs a reason');
    response = await doctor(`/nursing/patients/${leo}/dismissal`, 'POST', { vitalsId: set.id, alert: 'news2', reason: 'Known chronic hypoxia' });
    assert.equal(response.status, 200);
    assert.deepEqual((({ kind, by, reason }) => ({ kind, by, reason }))(response.data.nursing.entries.at(-1)), { kind: 'alertDismissal', by: 'Andres Mägi', reason: 'Known chronic hypoxia' });
    assert.ok(response.data.tasks.filter(item => item.vitalsId === set.id).every(item => item.status !== 'open'), 'Open alert work items of the set are closed');
  } finally { await app.close(); }
});

test('handover includes fluid at now without overlapping adjacent shift totals', () => {
  const record = { ...patientRecords[0], medications: [], specialties: [] };
  const entries = [{ kind: 'fluid', patientId: record.patient.id, time: demoNow, direction: 'in', route: 'Oral', volume: 125, status: 'Recorded' }];
  const start = local('07:00'), end = local('15:00');
  assert.equal(fluidBalance(record, entries, start, demoNow).intake, 0);
  assert.equal(fluidBalance(record, entries, demoNow, end).intake, 125);
  assert.equal(handoverSections(record, { entries, since: start, now: demoNow }).find(section => section.id === 'fluids').lines[0].params.intake, 125);
});

test('nurse tasks offer a fresh recording action alongside completed slots', async () => {
  const { installNursing, nursingTaskSection } = await import('../ehr/nursing-view.js');
  const record = patientRecords[0];
  const previousDocument = globalThis.document;
  const previousAddEventListener = globalThis.addEventListener;
  globalThis.document = { head: { append() {} }, createElement: () => ({}), addEventListener() {} };
  globalThis.addEventListener = () => {};
  try {
    installNursing({ state: { nursing: { entries: seedNursingEntries }, currentUser: { role: 'nurse' }, settings: {} }, root: { addEventListener() {} }, dialog: { addEventListener() {} }, time: value => value });
    const html = nursingTaskSection(record);
    assert.match(html, /dose-chip given[^>]*disabled/);
    assert.ok(html.includes(`data-nu-perform="NUR-SEED-2|pain-check|${demoNow}"`));
    assert.match(html, /Record intervention now/);
  } finally { globalThis.document = previousDocument; globalThis.addEventListener = previousAddEventListener; }
});

test('only vital signs or a reason clear missed rounds, and the next missed round is overdue again', () => {
  const record = { patient: { location: { setting: 'Inpatient' }, admission: local('07:00'), observationTimes: [{ time: '08:00' }, { time: '10:00' }, { time: '14:00' }] }, vitals: [] };
  const missed = { count: 2, since: local('08:00') };
  assert.deepEqual(overdueObservations(record, local('10:45')), missed);
  assert.deepEqual(overdueObservations({ ...record, vitals: [{ time: local('10:40'), values: { weight: 70, pain: 2 } }] }, local('10:45')), missed, 'a weight or pain score alone does not count');
  const marked = { ...record, observationsNotDone: [{ since: local('08:00'), time: local('14:10') }] };
  assert.equal(overdueObservations(marked, local('14:20')), null);
  assert.deepEqual(overdueObservations(marked, local('14:45')), { count: 1, since: local('14:00') }, 'a round not yet late when marked is not covered');
  assert.deepEqual(observationRounds(marked, '2026-12-04').map(round => Boolean(round.notDone)), [true, true, false]);
  // Without planned times the NEWS2 minimum (here hourly) moves on one measurement at a time.
  const sick = { ...record, patient: { ...record.patient, observationTimes: [] }, vitals: [{ time: local('08:00'), values: { heartRate: 135, systolic: 120, respiratoryRate: 16, spo2: 98, oxygen: false, temperature: 37, consciousness: 'A' } }] };
  assert.equal(overdueObservations(sick, local('09:40')).since, local('09:00'));
  const skipped = { ...sick, observationsNotDone: [{ since: local('09:00'), time: local('09:40') }] };
  assert.equal(overdueObservations(skipped, local('10:20')), null);
  assert.equal(overdueObservations(skipped, local('10:30')).since, local('10:00'));
});

test('missed rounds are marked not done with a reason by staff who record observations', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres');
    assert.equal((await admin('/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-04T14:45', expectedVersion: 0 })).status, 200);
    const nurse = await app.as('demo-jaana'), physio = await app.as('demo-katrin'), route = `/nursing/patients/${maya}/observations-not-done`;
    const chart = response => response.data.records.find(item => item.patient.id === maya);
    const body = { ...overdueObservations(chart(await nurse('/workspace')), local('14:45')), reason: 'Patient refused' };
    assert.deepEqual(body, { since: local('10:00'), count: 2, reason: 'Patient refused' });
    assert.equal((await nurse(route, 'POST', { ...body, reason: ' ' })).status, 400, 'A reason is needed');
    assert.equal((await nurse(route, 'POST', { ...body, count: 1 })).status, 409, 'Rounds the user did not see are not covered');
    assert.equal((await physio(route, 'POST', body)).status, 403);
    const response = await nurse(route, 'POST', body), record = chart(response);
    assert.equal(response.status, 200, response.data.error);
    assert.equal(overdueObservations(record, local('14:50')), null);
    assert.ok(record.events.some(item => item.label === 'Observations not done' && item.detail === 'Patient refused · Jaana Ilves'));
    assert.equal((await nurse(route, 'POST', body)).status, 409, 'Nothing is missed any more');
  } finally { await app.close(); }
});

test('escalation monitoring starts at the documented time and a later routine plan supersedes it', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    const record = response => response.data.records.find(item => item.patient.id === maya);
    const at = hhmm => local(hhmm);
    let response = await nurse('/vitals', 'POST', { patientId: maya, round: null, time: at('10:25'), values: { heartRate: 108 } });
    const set = record(response).vitals.at(-1);
    const body = { vitalsId: set.id, called: 'Andres Mägi', calledAt: at('10:28'), frequency: 'Hourly' };
    assert.equal((await nurse(`/nursing/patients/${maya}/escalation`, 'POST', { ...body, vitalsId: 'missing' })).status, 404);
    response = await nurse(`/nursing/patients/${maya}/escalation`, 'POST', body);
    assert.equal(response.status, 200);
    let rounds = observationRounds(record(response), '2026-12-04');
    assert.deepEqual(rounds.filter(r => r.at < at('10:28')).map(r => r.at), ['02:00', '06:00', '10:00'].map(at), 'No retrospective hourly backlog');
    assert.ok(rounds.some(r => r.at === at('11:00')), 'Escalation schedules the next hourly round');
    assert.equal(activeObservationPlan(record(response)).frequency, 'Hourly');
    const mistaken = response.data.nursing.entries.findLast(item => item.kind === 'escalation' && item.vitalsId === set.id);
    response = await nurse(`/nursing/entries/${mistaken.id}/error`, 'POST', {});
    assert.equal(response.status, 200);
    assert.ok(!observationRounds(record(response), '2026-12-04').some(r => r.at === at('11:00')), 'An erroneous escalation no longer schedules rounds');
    response = await nurse(`/nursing/patients/${maya}/escalation`, 'POST', body);
    assert.equal(response.status, 200);
    // Restoring the unchanged routine times must still end an active escalation schedule.
    const routine = record(response).patient.observationTimes;
    response = await nurse(`/patients/${maya}/details/observationTimes`, 'PUT', { value: routine });
    assert.equal(response.status, 200);
    assert.ok(!activeObservationPlan(record(response)).frequency);
    assert.ok(!observationRounds(record(response), '2026-12-04').some(r => r.at === at('11:00')));
    response = await nurse('/workspace');
    assert.ok(!observationRounds(record(response), '2026-12-05').some(r => r.at === '2026-12-05T09:00:00.000Z'), 'Plan persists after reload and across days');
    const history = (await nurse(`/patients/${maya}/history`)).data.history;
    const revision = history.find(item => item.entityType === 'observationTimes');
    response = await nurse(`/revisions/${revision.id}/revert`, 'POST', {});
    assert.equal(response.status, 200);
    assert.equal(activeObservationPlan(record(response)).frequency, 'Hourly', 'Undo restores the prior monitoring plan');
    assert.ok(observationRounds(record(response), '2026-12-04').some(r => r.at === at('11:00')));
    for (const frequency of [undefined, 'Hourly']) {
      const latest = (await nurse(`/patients/${maya}/history`)).data.history.find(item => item.entityType === 'observationTimes');
      response = await nurse(`/revisions/${latest.id}/revert`, 'POST', {});
      assert.equal(response.status, 200);
      assert.equal(activeObservationPlan(record(response)).frequency, frequency, 'Repeated undo/redo preserves the plan');
    }
    const escalation = response.data.nursing.entries.findLast(item => item.kind === 'escalation' && item.vitalsId === set.id);
    response = await nurse(`/nursing/entries/${escalation.id}/error`, 'POST', {});
    assert.equal(response.status, 200);
    // The later explicit restoration is still active; removing the original entry does not erase it.
    assert.equal(activeObservationPlan(record(response)).frequency, 'Hourly');
  } finally { await app.close(); }
});

test('monitoring changes preserve recorded rounds and handle shorter intervals and continuous monitoring', () => {
  const base = patientRecords[0], routine = base.patient.observationTimes;
  const record = { ...base, vitals: [{ id: 'done', round: local('11:00'), time: local('11:00'), values: { heartRate: 90 } }], observationPlans: [
    { at: null, times: routine }, { at: local('10:28'), frequency: 'Every 15 minutes' }, { at: local('12:05'), times: routine },
  ] };
  let rounds = observationRounds(record, '2026-12-04');
  assert.ok(rounds.some(r => r.at === local('10:30')));
  assert.ok(!rounds.some(r => r.at === local('10:15')));
  assert.ok(rounds.some(r => r.at === local('11:00') && r.set.id === 'done'));
  assert.ok(!rounds.some(r => r.at === local('12:15')));
  assert.ok(rounds.some(r => r.at === local('14:00')));
  const changed = { ...record, observationPlans: [{ at: null, times: routine }, { at: local('10:28'), frequency: 'Every 4 hours' }] };
  assert.ok(observationRounds(changed, '2026-12-04').some(r => r.at === local('11:00') && r.set.id === 'done'), 'A completed round survives a schedule change');
  const continuous = { ...record, observationPlans: [{ at: null, times: routine }, { at: local('10:28'), frequency: 'Continuous' }] };
  assert.equal(activeObservationPlan(continuous).frequency, 'Continuous');
  assert.ok(!observationRounds(continuous, '2026-12-04').some(r => r.at === local('10:30')), 'Continuous bedside monitoring does not invent timed rounds');
});
