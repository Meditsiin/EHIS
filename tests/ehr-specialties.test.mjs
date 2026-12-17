import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords } from '../ehr/model.js';
import { parsePersonalCode } from '../ehr/adt.js';
import { translate } from '../ehr/i18n.js';
import {
  seedCatalogues, checkCatalogue, checkValues, nrsScore, nutritionNeeds, intakeSummary, kitchenList, automaticMenu, dueDate, gestation, partogramAlerts, newbornCode,
  involuntaryState, studyCandidates, studyVisits, screeningDue, specialtyTasks, specialtyBadges, modalityWorklist, optionsFor,
  kinds, groups, catalogueTitles, catalogueFields, studies, programmes, respiratoryTimeline, respiratoryText,
} from '../ehr/specialties.js';
import { rowPoints } from '../ehr/nursing.js';
import { respiratoryHistory } from '../ehr/specialties-view.js';
import { medicationStopBadge } from '../ehr/views.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';
const ago = hours => new Date(Date.parse('2026-12-04T10:30:00+02:00') - hours * 3600000).toISOString();

const recordOf = (data, id) => data.records.find(item => item.patient.id === id);
const latest = (data, id, kind) => recordOf(data, id).specialties.filter(item => item.kind === kind).at(-1);

test('nutrition rules: NRS-2002, requirements, intake and the kitchen list with automatic menus', () => {
  assert.deepEqual(nrsScore({ nutrition: '2', disease: '1', weightLoss: true }, 58), { score: 3, atRisk: true, prescreen: true });
  assert.equal(nrsScore({ nutrition: '1', disease: '1' }, 75).score, 3, 'age 70 or more adds a point');
  const plan = { weightKg: 70, heightCm: 170, kcalPerKg: 25, proteinPerKg: 1.2, fluidPerKg: 30, productId: 'en-energy', hours: 20 };
  assert.deepEqual(nutritionNeeds(plan), { energy: 1750, protein: 84, fluid: 2100, bmi: 24.2, product: seedCatalogues.enteral[1], volume: 1170, rate: 59, productProtein: 70 });
  const summary = intakeSummary({ values: plan, entries: [{ time: '2026-12-04T08:00:00+02:00', eatenPercent: '50', oralMl: 200, enteralMl: 500, outputMl: 300 }, { time: '2026-12-03T08:00:00+02:00', enteralMl: 900 }] }, '2026-12-04');
  assert.deepEqual([summary.entries, summary.energy, summary.fluidIn, summary.balance], [1, 1083, 700, 400]);
  assert.deepEqual(automaticMenu(['vegetarian', 'diabetic', 'gluten'], seedCatalogues.menus), ['diabetic', 'gluten-free', 'vegetarian'], 'every restriction counts, in catalogue order');
  assert.equal(automaticMenu(['nbm', 'diabetic'], seedCatalogues.menus), null, 'nil by mouth orders no meal');
  assert.deepEqual(automaticMenu([], seedCatalogues.menus), ['standard']);
  const diet = (values, status = 'Active') => ({ kind: 'dietOrder', status, values: { restrictions: [], menuId: null, meals: ['breakfast', 'lunch', 'dinner'], supplementId: null, from: '2026-12-01', note: null, ...values } });
  const records = [
    { patient: { ...patientRecords[0].patient }, specialties: [diet({ restrictions: ['gluten'], note: 'Coeliac' })] },
    { patient: { ...patientRecords[1].patient }, specialties: [diet({ meals: ['breakfast'] })] },
    { patient: { id: 'X', name: 'Surgical patient', location: { setting: 'Inpatient', ward: 'Ward 3A', bed: '1' } }, specialties: [] },
    { patient: { ...patientRecords[2].patient }, specialties: [] },
  ];
  const lunch = kitchenList(records, { date: '2026-12-04', meal: 'lunch', groupBy: 'department' });
  assert.deepEqual(lunch.map(group => [group.group, group.items.map(item => [item.name, item.menuId, item.automatic])]), [['General surgery', [['Surgical patient', 'standard', true]]], ['Internal medicine', [['Maya Bennett', 'gluten-free', true]]]]);
  assert.deepEqual(kitchenList(records, { meal: 'breakfast', groupBy: 'floor' }).map(group => group.group), ['3', '4']);
});

test('an enhanced observation order has its own header badge until it is ended', () => {
  const observation = { id: 'SPC-OBS', kind: 'observation', status: 'Active', values: { observationLevel: 'Continuous 1:1' } };
  const badge = record => specialtyBadges({ patient: { sex: 'Male', age: 30, unknown: true }, specialties: [record] }).find(item => item.id === 'SPC-OBS');
  assert.deepEqual(badge(observation), { text: 'Observation: {level}', params: { level: 'Continuous 1:1' }, tone: 'amber', id: 'SPC-OBS' });
  assert.equal(badge({ ...observation, status: 'Ended' }), undefined);
});

test('study medication search recognises aliases and only currently active prescriptions', () => {
  const record = patientRecords[0], medicine = record.medications.find(item => item.drugId === 'amlodipine');
  const candidates = (medications, medication) => studyCandidates([{ ...record, medications }], { medication }).map(item => item.patientId);
  for (const query of ['Norvasc', 'amlodipiin', 'C08CA01', 'Norvasc oral']) assert.deepEqual(candidates([medicine], query), [maya], query);
  for (const medication of [{ ...medicine, status: 'Stopped' }, { ...medicine, start: ago(-1) }, { ...medicine, end: ago(1) }]) assert.deepEqual(candidates([medication], 'Norvasc'), []);
  assert.deepEqual(candidates([medicine], 'Norvasc IV'), [], 'The requested route must belong to the actual prescription');
  const custom = { ...medicine, drugId: null, name: 'Custom botanical mixture' };
  assert.deepEqual(candidates([custom], 'mixture custom'), [maya], 'Free-text medicines remain searchable by all words');
  assert.deepEqual(candidates([custom], 'Norvasc'), [], 'Aliases are only attached to their own medicine');
});

test('study laboratory thresholds use released values and ignore newer drafts or erroneous results', () => {
  const observations = [
    { testId: 'creatinine', value: 80, time: ago(4), status: 'Released' },
    { testId: 'creatinine', value: 90, time: ago(3), status: 'Amended' },
    { testId: 'creatinine', value: 200, time: ago(2), status: 'Entered in error' },
    { testId: 'creatinine', value: 250, time: ago(1), status: 'Entered' },
  ];
  const candidates = (rows, operator) => studyCandidates([{ ...patientRecords[0], observations: rows }], { testId: 'creatinine', operator, value: 100 });
  assert.deepEqual(candidates(observations, '<').map(row => row.lab), [{ value: 90, time: ago(3) }]);
  assert.deepEqual(candidates(observations, '>='), [], 'Unreleased or invalid high values cannot create a matching cohort');
  assert.deepEqual(candidates(observations.slice(2), '>='), [], 'A patient with no valid result cannot satisfy a threshold');
});

test('obstetric, psychiatric, study and screening rules', () => {
  assert.equal(dueDate('2026-03-20'), '2026-12-25');
  assert.deepEqual(gestation('2026-03-20', '2026-12-04'), { weeks: 37, days: 0 });
  assert.deepEqual(partogramAlerts([{ time: ago(4), dilatation: 4 }, { time: ago(0), dilatation: 5 }]), ['Cervical dilatation is slower than 1 cm per hour (alert line crossed).']);
  assert.deepEqual(partogramAlerts([{ time: ago(4), dilatation: 4 }, { time: ago(0), dilatation: 9 }]), []);
  for (const [sex, serial] of [['Female', 201], ['Male', 345], ['Female', 7]]) {
    const code = newbornCode('2026-12-04', sex, serial);
    assert.equal(parsePersonalCode(code), null, code);
  }
  const episode = start => ({ status: 'Active', values: { start, basis: 'Emergency decision (up to 48 hours)' }, messages: [] });
  assert.equal(Math.round(involuntaryState(episode(ago(30))).hoursLeft), 18);
  assert.equal(involuntaryState(episode(ago(50))).expired, true);
  assert.equal(involuntaryState({ ...episode(ago(50)), extension: { until: '2026-12-20' } }).expired, false);

  const candidates = studyCandidates(patientRecords.map(record => ({ ...record, diagnoses: [{ code: 'I10', status: 'Active' }] })), { ageMin: 50, ageMax: 85, include: 'I10', exclude: 'N18.5', testId: 'egfr', operator: '>=', value: 30 });
  assert.deepEqual(candidates.map(item => item.name), ['Maya Bennett', 'Leo Anders']);
  assert.deepEqual(studyCandidates(patientRecords.slice(0, 3), { sex: 'Female', ageMin: 40 }).map(item => item.name), ['Maya Bennett', 'Nora Williams']);
  const fields = [{ patientId: maya, fieldId: 'ef', type: 'Number', label: 'EF', value: 35, at: ago(2), code: 'local:EF' }, { patientId: leo, fieldId: 'ef', type: 'Number', label: 'EF', value: 55, at: ago(1), code: 'local:EF' }];
  const query = { medication: 'amlodipine', fieldId: 'ef', fieldOperator: '<=', fieldValue: 40 };
  assert.deepEqual(studyCandidates(patientRecords, query, fields).map(item => item.patientId), [maya]);
  assert.equal(studyCandidates(patientRecords, query, []).length, 0, 'Missing values cannot satisfy a threshold');
  assert.equal(studyCandidates(patientRecords.map(record => ({ ...record, restricted: true })), query, fields).length, 0, 'Restricted charts cannot enter a cohort through a separate field value');
  assert.equal(studyCandidates(patientRecords, query, [...fields, { ...fields[0], value: 60, at: ago(1) }]).length, 0, 'Latest measurement wins');
  assert.equal(studyCandidates(patientRecords, { medication: 'No such medicine' }).length, 0);
  assert.throws(() => studyCandidates(patientRecords, { fieldId: 'ef', fieldOperator: '<=', fieldValue: null }), /numeric threshold/);
  assert.deepEqual(studyVisits({ values: { studyId: 'HEART-EE', consentDate: '2026-11-20' }, entries: [{ procedure: 'Baseline visit' }] }).map(visit => [visit.date, visit.done]), [['2026-11-20', true], ['2026-12-04', false], ['2026-12-18', false], ['2027-02-18', false]]);
  assert.deepEqual(screeningDue({ patient: patientRecords[0].patient, specialties: [{ kind: 'screening', values: { programmeId: 'breast', invited: '2025-09-15', attended: '2025-10-10' } }] }).map(item => item.id), ['cervical']);
  assert.deepEqual(screeningDue({ patient: patientRecords[1].patient }).map(item => item.id), ['colorectal']);
  assert.throws(() => checkValues('pregnancy', { lmp: '2026-03-20', gravida: 2, para: 1 }, { record: patientRecords[1] }), /female/);
  assert.throws(() => checkValues('brainDeath', { cause: 'Bleed', preconditions: true, exam1Time: ago(8), exam1ById: 'demo-andres', exam2Time: ago(2), exam2ById: 'demo-andres', tests: ['Apnoea test positive'], paco2: 8.5 }), /different doctors/);
  assert.throws(() => checkValues('nutritionPlan', { weightKg: 70, heightCm: 170, kcalPerKg: 45, proteinPerKg: 1.2, fluidPerKg: 30, route: 'Oral', goals: 'x', reassessOn: '2026-12-08' }), /reason for targets/);
  assert.throws(() => checkValues('dietOrder', { meals: ['brunch'], from: '2026-12-04' }), /Meals/);
  assert.throws(() => checkCatalogue('menus', [{ label: 'A', kcalPerDay: 2000 }, { label: 'a', kcalPerDay: 1500 }]), /listed once/);
  assert.deepEqual(checkCatalogue('enteral', [{ label: 'New feed', kcalPerMl: 1.2, proteinPerMl: 0.05 }])[0].id, 'enteral-1');
  assert.equal(modalityWorklist({ appointments: [{ id: 'A', patientId: leo, deviceId: 'echo', start: '2026-12-04T10:30:00.000Z', status: 'Booked', reason: 'Echo' }], records: patientRecords })[0].tags.find(tag => tag[0] === '0010,0010')[2], 'ANDERS^LEO');
});

test('doctors save EF through the echocardiography form and combine it with study criteria without seeing restricted patients', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-siim'), colleague = await app.as('demo-eleri');
    const state = (await doctor('/workspace')).data;
    assert.equal(state.currentUser.admin, false);
    const ef = state.admin.config.fields.find(item => item.id === 'fld-ef');
    assert.deepEqual([ef.label, ef.form, ef.type, ef.min, ef.max], ['Ejection fraction (EF, %)', 'Echocardiography', 'Number', 0, 100]);
    const save = (user, patientId, encounterId, value, version = 0) => user('/forms/values', 'POST', { patientId, encounterId, form: ef.form, values: { [ef.id]: value }, versions: { [ef.id]: version } });
    const query = criteria => doctor('/reports/candidates', 'POST', { studyId: 'HEART-EE', criteria });
    const criteria = { fieldId: ef.id, fieldOperator: '<=', fieldValue: 40 };
    assert.deepEqual((await query(criteria)).data.rows, [], 'An unrecorded EF cannot satisfy the threshold');
    assert.equal((await save(doctor, maya, 'current', 101)).status, 400);
    let response = await save(doctor, maya, 'current', 35);
    assert.equal(response.status, 200, response.data.error);
    assert.equal((await save(colleague, nora, 'visit-referral', 30)).status, 200);
    assert.equal(recordOf((await doctor('/workspace')).data, nora).restricted, true);
    response = await query(criteria);
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.rows.map(item => item.patientId), [maya], 'A matching EF on a restricted chart stays excluded');
    assert.deepEqual(response.data.rows[0].field, { label: ef.label, value: 35, time: response.data.rows[0].field.time, code: ef.code });
    response = await query({ ...criteria, include: 'K80', medication: 'amlodipine', testId: 'creatinine', operator: '<', value: 100 });
    assert.deepEqual(response.data.rows.map(item => item.patientId), [maya], 'EF combines with diagnosis, medicine and laboratory thresholds');
    assert.equal((await save(doctor, maya, 'current', 55, 1)).status, 200);
    assert.deepEqual((await query(criteria)).data.rows, [], 'The current saved EF replaces the earlier value');
  } finally { await app.close(); }
});

test('nurses order diets, the seeded records show in charts, tasks and badges, and students only read', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    let { data } = await nurse('/workspace');
    assert.deepEqual(recordOf(data, maya).specialties.map(item => item.kind), ['nutritionScreening', 'nutritionPlan', 'dietOrder', 'screening']);
    const eventDetail = id => recordOf(data, maya).events.find(event => event.specialtyId === id).detail;
    assert.deepEqual(['SPC-MAYA-DIET', 'SPC-MAYA-NRS', 'SPC-MAYA-PLAN'].map(eventDetail), ['Low-fat', 'NRS-2002 score 3', 'Signed'], 'A chart event names the diet or score');
    assert.deepEqual(data.specialties.versions.menus, 0);
    const leoRecord = recordOf(data, leo);
    assert.deepEqual(specialtyBadges(leoRecord).map(badge => badge.text), ['Clinical study: {study}', 'Screening due: {programme}']);
    assert.deepEqual(specialtyTasks(data.records, { id: 'demo-eleri' }).map(task => task.text), ['Study patient admitted ({study})', 'Study visit due: {visit} ({study})']);
    assert.deepEqual(specialtyTasks(data.records, { id: 'demo-andres' }).map(task => task.text), ['Nutrition reassessment due']);

    const order = { patientId: leo, encounterId: 'current', kind: 'dietOrder', values: { restrictions: ['renal', 'diabetic'], meals: ['lunch', 'dinner'], from: '2026-12-04', note: 'Prefers soup' } };
    ({ data } = await nurse('/specialties', 'POST', order));
    const saved = latest(data, leo, 'dietOrder');
    assert.deepEqual([saved.status, saved.values.menuId, saved.author], ['Active', null, 'Jaana Ilves']);
    assert.equal(kitchenList(data.records, { meal: 'lunch' }).flatMap(group => group.items).find(item => item.patientId === leo).menuId, 'diabetic');
    assert.equal((await nurse(`/specialties/${saved.id}/status`, 'POST', { expectedVersion: 2, to: 'Stopped' })).status, 409, 'stale version');
    ({ data } = await nurse(`/specialties/${saved.id}/status`, 'POST', { expectedVersion: 1, to: 'Stopped' }));
    assert.equal(latest(data, leo, 'dietOrder').status, 'Stopped');
    assert.equal((await nurse(`/specialties/${saved.id}`, 'PUT', { expectedVersion: 2, values: order.values })).status, 409, 'a stopped order is closed');

    const student = await app.as('demo-kai');
    assert.equal((await student('/specialties', 'POST', order)).status, 403);
    assert.equal((await nurse('/specialties', 'POST', { patientId: leo, encounterId: 'current', kind: 'involuntary', values: {} })).status, 403, 'involuntary treatment is a doctor decision');
    assert.equal((await nurse('/specialties', 'POST', { ...order, values: { ...order.values, restrictions: ['invented'] } })).status, 400);

    // Intake entries on the seeded plan.
    const intake = { time: ago(1), meal: 'lunch', eatenPercent: '75', oralMl: 150, enteredBy: 'Staff' };
    ({ data } = await nurse('/specialties/SPC-MAYA-PLAN/entry', 'POST', { expectedVersion: 1, entry: intake }));
    assert.equal(latest(data, maya, 'nutritionPlan').entries.length, 2);
    assert.equal((await nurse('/specialties/SPC-MAYA-PLAN/entry', 'POST', { expectedVersion: 2, entry: { ...intake, time: '2026-12-05T10:00:00Z' } })).status, 400, 'entries cannot be in the future');

    // Catalogues: administrators and department heads only, with version checks; Reset demo keeps them.
    const items = [...data.specialties.catalogues.menus, { label: 'Halal menu', kcalPerDay: 2000 }];
    assert.equal((await nurse('/specialties/catalogues/menus', 'POST', { items, expectedVersion: 0 })).status, 403);
    const admin = await app.as('demo-andres');
    ({ data } = await admin('/specialties/catalogues/menus', 'POST', { items, expectedVersion: 0 }));
    assert.equal(data.specialties.catalogues.menus.at(-1).id, 'menus-10');
    assert.equal((await admin('/specialties/catalogues/menus', 'POST', { items, expectedVersion: 0 })).status, 409);
    ({ data } = await admin('/reset', 'POST', { reason: 'Test reset' }));
    assert.equal(data.specialties.versions.menus, 1);
    assert.equal(recordOf(data, leo).specialties.length, 1, 'Reset demo removes saved records and keeps the seeded ones');
  } finally { await app.close(); }
});

test('resuscitation protocol: team roles, timed events, shock energy and entries made later marked retrospective', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    await nurse(`/patients/${leo}/access`, 'POST', { reason: { kind: 'treatment' } });
    let { data } = await nurse('/specialties', 'POST', { patientId: leo, encounterId: 'current', kind: 'resuscitation', values: { type: 'Cardiac arrest', start: ago(0.5), leaderId: 'demo-andres', airwayId: 'demo-jaana' } });
    const protocol = latest(data, leo, 'resuscitation');
    assert.equal(protocol.status, 'Draft');
    const entry = (version, values) => nurse(`/specialties/${protocol.id}/entry`, 'POST', { expectedVersion: version, entry: { joules: null, detail: null, ...values } });
    assert.equal((await entry(1, { time: ago(0), event: 'Shock' })).status, 400, 'a shock needs its energy');
    ({ data } = await entry(1, { time: ago(0), event: 'Shock', joules: 200 }));
    ({ data } = await entry(2, { time: ago(0.4), event: 'CPR started' }));
    const entries = latest(data, leo, 'resuscitation').entries;
    assert.deepEqual(entries.map(item => [item.event, Boolean(item.retrospective)]), [['Shock', false], ['CPR started', true]]);
  } finally { await app.close(); }
});

test('birth record: sign, population register code, confirmation, birth card and the newborn record linked to the mother', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    await nurse(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    assert.equal((await nurse('/specialties', 'POST', { patientId: leo, encounterId: 'current', kind: 'pregnancy', values: { lmp: '2026-03-20', gravida: 2, para: 1 } })).status, 400);
    let { data } = await nurse('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'pregnancy', values: { lmp: '2026-03-01', gravida: 2, para: 1, bloodGroup: 'B', rhesus: 'Positive' } });
    const pregnancy = latest(data, nora, 'pregnancy');
    assert.equal((await nurse('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'pregnancy', values: { lmp: '2026-03-01', gravida: 2, para: 1 } })).status, 409, 'one open pregnancy');
    ({ data } = await nurse(`/specialties/${pregnancy.id}/send`, 'POST', { expectedVersion: 1, message: 'pregnancyRegistration' }));
    assert.match(latest(data, nora, 'pregnancy').messages[0].messageId, /^MSG-DEMO-\d{6}$/);

    ({ data } = await nurse('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'labour', values: { onset: 'Spontaneous', start: ago(8) } }));
    const labour = latest(data, nora, 'labour');
    ({ data } = await nurse(`/specialties/${labour.id}/entry`, 'POST', { expectedVersion: 1, entry: { time: ago(6), dilatation: 4, fetalHeart: 140 } }));
    ({ data } = await nurse(`/specialties/${labour.id}/entry`, 'POST', { expectedVersion: 2, entry: { time: ago(3), dilatation: 9, fetalHeart: 135 } }));
    assert.equal(partogramAlerts(latest(data, nora, 'labour').entries).length, 0);

    const birth = { birthTime: ago(2), fullDilatation: ago(2.5), placentaTime: ago(1.8), mode: 'Spontaneous vaginal', bloodLossMl: 300, perineum: 'First-degree tear', babySex: 'Male', weightG: 3480, lengthCm: 51, headCm: 35, apgar1: 8, apgar5: 9 };
    assert.equal((await nurse('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'birth', values: { ...birth, placentaTime: ago(3) } })).status, 400, 'stages in order');
    ({ data } = await nurse('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'birth', values: birth }));
    let record = latest(data, nora, 'birth');
    assert.equal(record.status, 'Draft');
    assert.equal((await nurse(`/specialties/${record.id}/request-code`, 'POST', { expectedVersion: 1 })).status, 409, 'sign first');
    assert.equal((await nurse(`/specialties/${record.id}/send`, 'POST', { expectedVersion: 1, message: 'birthCard' })).status, 409);
    ({ data } = await nurse(`/specialties/${record.id}/sign`, 'POST', { expectedVersion: 1 }));
    ({ data } = await nurse(`/specialties/${record.id}/request-code`, 'POST', { expectedVersion: 2 }));
    record = latest(data, nora, 'birth');
    assert.equal(parsePersonalCode(record.population.code), null);
    assert.equal((await nurse(`/specialties/${record.id}/newborn`, 'POST', { expectedVersion: 3 })).status, 409, 'confirm the code first');
    ({ data } = await nurse(`/specialties/${record.id}/confirm-code`, 'POST', { expectedVersion: 3 }));
    ({ data } = await nurse(`/specialties/${record.id}/newborn`, 'POST', { expectedVersion: 4 }));
    record = latest(data, nora, 'birth');
    const baby = recordOf(data, record.newbornId);
    assert.deepEqual([baby.patient.name, baby.patient.personalCode, baby.patient.sex, baby.patient.contact.nextOfKin.name], ['Baby Williams', record.population.code, 'Male', 'Nora Williams']);
    const newborn = baby.specialties[0];
    assert.deepEqual([newborn.kind, newborn.motherId, newborn.birthId, newborn.birth.apgar5, newborn.birth.weightG], ['newborn', nora, record.id, 9, 3480]);
    assert.equal((await nurse(`/specialties/${record.id}/newborn`, 'POST', { expectedVersion: 5 })).status, 409, 'opened once');
    ({ data } = await nurse(`/specialties/${newborn.id}/entry`, 'POST', { expectedVersion: 1, entry: { time: ago(0.5), weightG: 3460, temperature: 36.8, jaundice: 'None' } }));
    assert.equal(latest(data, record.newbornId, 'newborn').entries.length, 1);
    ({ data } = await nurse(`/specialties/${record.id}/send`, 'POST', { expectedVersion: 5, message: 'birthCard' }));
    assert.equal((await nurse(`/specialties/${record.id}/send`, 'POST', { expectedVersion: 6, message: 'birthCard' })).status, 409, 'sent once');
  } finally { await app.close(); }
});

test('involuntary treatment limits, court notices and organ donation steps', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const values = { start: ago(50), basis: 'Emergency decision (up to 48 hours)', courtId: 'harju', grounds: 'Acute psychosis with danger to others.' };
    let { data } = await doctor('/specialties', 'POST', { patientId: leo, encounterId: 'current', kind: 'involuntary', values });
    let episode = latest(data, leo, 'involuntary');
    assert.equal(involuntaryState(episode).expired, true);
    assert.deepEqual(specialtyTasks(data.records, { id: 'demo-andres' }).map(task => task.text).filter(text => /Involuntary/.test(text)), ['Involuntary treatment time limit passed: end it or record a court order']);
    assert.equal((await doctor(`/specialties/${episode.id}`, 'PUT', { expectedVersion: 1, values })).status, 409, 'continuing past the limit is blocked');
    ({ data } = await doctor(`/specialties/${episode.id}/send`, 'POST', { expectedVersion: 1, message: 'courtNotice' }));
    assert.equal(latest(data, leo, 'involuntary').messages[0].to, 'Harju County Court (demo)');
    assert.equal((await doctor(`/specialties/${episode.id}/extend`, 'POST', { expectedVersion: 2, courtOrder: '2-26-1234', until: '2027-06-01' })).status, 400, 'at most three months');
    ({ data } = await doctor(`/specialties/${episode.id}/extend`, 'POST', { expectedVersion: 2, courtOrder: '2-26-1234', until: '2026-12-31' }));
    episode = latest(data, leo, 'involuntary');
    assert.equal(involuntaryState(episode).expired, false);
    ({ data } = await doctor(`/specialties/${episode.id}/end`, 'POST', { expectedVersion: 3, time: ago(0.1), reason: 'Danger resolved' }));
    episode = latest(data, leo, 'involuntary');
    assert.deepEqual([episode.status, episode.messages.map(item => item.key)], ['Ended', ['courtNotice', 'endNotice']]);

    ({ data } = await doctor('/specialties', 'POST', { patientId: maya, encounterId: 'current', kind: 'donation', values: { coordinatorId: 'demo-piret', bloodGroup: 'O' } }));
    const donation = latest(data, maya, 'donation');
    assert.equal((await doctor(`/specialties/${donation.id}/status`, 'POST', { expectedVersion: 1, to: 'Brain death confirmed' })).status, 409, 'needs a signed protocol');
    const protocol = { cause: 'Intracranial haemorrhage', preconditions: true, exam1Time: ago(8), exam1ById: 'demo-andres', exam2Time: ago(2), exam2ById: 'demo-siim', tests: (await import('../ehr/specialties.js')).brainDeathTests, paco2: 8.6 };
    ({ data } = await doctor('/specialties', 'POST', { patientId: maya, encounterId: 'current', kind: 'brainDeath', values: protocol }));
    const brainDeath = latest(data, maya, 'brainDeath');
    ({ data } = await doctor(`/specialties/${brainDeath.id}/sign`, 'POST', { expectedVersion: 1 }));
    ({ data } = await doctor(`/specialties/${donation.id}/status`, 'POST', { expectedVersion: 1, to: 'Brain death confirmed' }));
    assert.equal((await doctor(`/specialties/${donation.id}/status`, 'POST', { expectedVersion: 2, to: 'Consent obtained' })).status, 409, 'needs the relatives’ decision');
    ({ data } = await doctor(`/specialties/${donation.id}/entry`, 'POST', { expectedVersion: 2, entry: { task: 'Inform the transplant centre', assigneeId: 'demo-piret', due: '2026-12-04T12:00:00+02:00' } }));
    const nurse = await app.as('demo-piret');
    ({ data } = await nurse('/workspace'));
    assert.deepEqual(specialtyTasks(data.records, { id: 'demo-piret' }).map(task => task.params?.task).filter(Boolean), ['Inform the transplant centre']);
    ({ data } = await nurse(`/specialties/${donation.id}/entry-done`, 'POST', { expectedVersion: 3, index: 0 }));
    assert.equal(latest(data, maya, 'donation').entries[0].done.by, 'Piret Nõmm');
  } finally { await app.close(); }
});

test('study enrolment in several studies, dialysis series booking and video visits', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-siim');
    let { data } = await doctor('/specialties', 'POST', { patientId: maya, encounterId: null, kind: 'studyEnrolment', values: { studyId: 'LIVER-EE', arm: 'Observational', consentDate: '2026-12-03', subjectId: 'LIV-001' } });
    assert.equal((await doctor('/specialties', 'POST', { patientId: maya, encounterId: null, kind: 'studyEnrolment', values: { studyId: 'LIVER-EE', arm: 'Observational', consentDate: '2026-12-03', subjectId: 'LIV-002' } })).status, 409);
    assert.equal((await doctor('/specialties', 'POST', { patientId: maya, encounterId: null, kind: 'studyEnrolment', values: { studyId: 'HEART-EE', arm: 'Observational', consentDate: '2026-12-03', subjectId: 'HEE-020' } })).status, 400, 'arm from the study');
    ({ data } = await doctor('/specialties', 'POST', { patientId: maya, encounterId: null, kind: 'studyEnrolment', values: { studyId: 'HEART-EE', arm: 'Blinded', consentDate: '2026-12-03', subjectId: 'HEE-020' } }));
    assert.deepEqual(recordOf(data, maya).specialties.filter(item => item.kind === 'studyEnrolment').map(item => item.values.studyId), ['LIVER-EE', 'HEART-EE']);
    const enrolment = latest(data, maya, 'studyEnrolment');
    ({ data } = await doctor(`/specialties/${enrolment.id}/entry`, 'POST', { expectedVersion: 1, entry: { time: ago(1), procedure: 'Baseline visit', billing: 'Study sponsor' } }));
    assert.equal(studyVisits(latest(data, maya, 'studyEnrolment'))[0].done, true);

    assert.equal((await doctor('/specialties/dialysis-series', 'POST', { patientId: leo, templateId: 'TPL-SAM-IM', from: '2026-12-07', sessions: 3 })).status, 400);
    ({ data } = await doctor('/specialties/dialysis-series', 'POST', { patientId: leo, templateId: 'TPL-RILEY-HD1', from: '2026-12-07', sessions: 3 }));
    const sessions = data.outpatient.appointments.filter(item => item.patientId === leo && item.room === 'Dialysis station 1');
    assert.deepEqual(sessions.map(item => item.start), ['2026-12-07T05:30:00.000Z', '2026-12-09T05:30:00.000Z', '2026-12-11T05:30:00.000Z']);
    ({ data } = await doctor('/specialties/dialysis-series', 'POST', { patientId: nora, templateId: 'TPL-RILEY-HD1', from: '2026-12-07', sessions: 1 }));
    assert.equal(data.outpatient.appointments.filter(item => item.anonymous && item.room === 'Dialysis station 1')[0].start, '2026-12-14T05:30:00.000Z', 'booked slots are skipped');

    const dialysis = { patientId: leo, encounterId: 'current', kind: 'dialysisSession', values: { appointmentId: sessions[0].id, start: ago(5), minutes: 240, access: 'Arteriovenous fistula', dryWeight: 80, preWeight: 82, ufMl: 2000 } };
    ({ data } = await doctor('/specialties', 'POST', dialysis));
    assert.equal(data.outpatient.appointments.find(item => item.id === sessions[0].id).status, 'Booked', 'a session recorded against a later day leaves that booking alone');
    assert.equal((await doctor('/specialties', 'POST', dialysis)).status, 409, 'One balance contribution per appointment');
    assert.equal((await doctor('/specialties', 'POST', { ...dialysis, patientId: nora })).status, 403, 'The doctor must open the outpatient chart before recording care');
    assert.equal((await doctor(`/patients/${nora}/access`, 'POST', { reason: { kind: 'consultation' } })).status, 200);
    assert.equal((await doctor('/specialties', 'POST', { ...dialysis, patientId: nora })).status, 400, 'Another patient cannot use the appointment');

    // DU5: a session recorded on the day of its booking finishes the booking, so the arrival list no longer shows it as waiting.
    ({ data } = await doctor('/specialties/dialysis-series', 'POST', { patientId: nora, templateId: 'TPL-RILEY-HD2', from: '2026-12-04', sessions: 1, weekdays: [5] }));
    const today = data.outpatient.appointments.find(item => item.patientId === nora && item.start === '2026-12-04T10:00:00.000Z');
    ({ data } = await doctor('/specialties', 'POST', { ...dialysis, patientId: nora, values: { ...dialysis.values, appointmentId: today.id, start: ago(0.5) } }));
    assert.equal(data.outpatient.appointments.find(item => item.id === today.id).status, 'Finished');

    const visit = { authMethod: 'Smart-ID (demo)', authConfirmed: false, verificationCode: '4821', note: 'Reviewed results by video.' };
    assert.equal((await doctor('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'telemedicine', values: visit })).status, 400, 'authentication must be confirmed');
    ({ data } = await doctor('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'telemedicine', values: { ...visit, authConfirmed: true } }));
    assert.equal(latest(data, nora, 'telemedicine').values.verificationCode, '4821');
  } finally { await app.close(); }
});

test('respiratory support changes retain the timed settings and prior version', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    const values = { changedAt: ago(2), mode: 'CPAP', pressure: 8, fio2: 40 };
    let response = await nurse('/specialties', 'POST', { patientId: leo, encounterId: 'current', kind: 'respiratorySupport', values });
    assert.equal(response.status, 200);
    const support = latest(response.data, leo, 'respiratorySupport');
    // A CPAP pressure sent with a nasal cannula is cleared, not kept.
    response = await nurse(`/specialties/${support.id}`, 'PUT', { expectedVersion: 1, values: { changedAt: ago(1), mode: 'Nasal cannula', flow: 2, pressure: 8 } });
    assert.equal(response.status, 200);
    const updated = latest(response.data, leo, 'respiratorySupport');
    assert.equal(updated.values.mode, 'Nasal cannula');
    assert.equal(updated.values.flow, 2);
    assert.equal(updated.values.pressure, null);
    const timeline = respiratoryTimeline({ specialties: [updated] });
    assert.deepEqual(timeline.map(respiratoryText), ['CPAP · FiO₂ 40 % · 8 cmH₂O', 'Nasal cannula · 2 L/min'], 'the earlier setting stays on the timeline');
    assert.deepEqual(rowPoints('respiratory', { record: { patient: {}, specialties: [updated] } }, ago(3), ago(0)).map(point => point.label), timeline.map(respiratoryText));
    const history = (await nurse(`/patients/${leo}/history`)).data.history.filter(e => e.entityId === support.id);
    assert.ok(history.some(e => e.before?.values.mode === 'CPAP' && e.after.values.mode === 'Nasal cannula'));
    assert.equal((await nurse(`/specialties/${support.id}`, 'PUT', { expectedVersion: 1, values })).status, 409);
  } finally { await app.close(); }
});

test('invasive ventilation validates settings and retains them across changes and stopping', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana');
    const values = { changedAt: ago(2), mode: 'Invasive mechanical ventilation', ventilatorMode: 'VCV', tidalVolume: 420, setRate: 16, peep: 8, fio2: 45 };
    const create = values => nurse('/specialties', 'POST', { patientId: leo, encounterId: 'current', kind: 'respiratorySupport', values });
    for (const invalid of [{ ...values, peep: null }, { ...values, tidalVolume: 0 }, { ...values, ventilatorMode: 'Unknown' }, { ...values, fio2: 101 }]) assert.equal((await create(invalid)).status, 400);
    let response = await create(values);
    assert.equal(response.status, 200);
    const support = latest(response.data, leo, 'respiratorySupport');
    response = await nurse(`/specialties/${support.id}`, 'PUT', { expectedVersion: 1, values: { ...values, changedAt: ago(1), mode: 'Nasal cannula', flow: 2 } });
    assert.equal(response.status, 200);
    const updated = latest(response.data, leo, 'respiratorySupport');
    assert.equal(updated.values.tidalVolume, null);
    const timeline = respiratoryTimeline({ specialties: [updated] });
    assert.deepEqual(timeline.map(respiratoryText), ['Invasive mechanical ventilation · VCV · 420 mL · 16 breaths/min · PEEP 8 cmH₂O · FiO₂ 45 %', 'Nasal cannula · 2 L/min · FiO₂ 45 %']);
    assert.deepEqual(rowPoints('respiratory', { record: { patient: {}, specialties: [updated] } }, ago(3), ago(0)).map(point => point.label), timeline.map(respiratoryText));
    response = await nurse(`/specialties/${support.id}/status`, 'POST', { expectedVersion: 2, to: 'Stopped' });
    assert.equal(response.status, 200);
    assert.deepEqual(respiratoryTimeline({ specialties: [latest(response.data, leo, 'respiratorySupport')] }).map(respiratoryText), timeline.map(respiratoryText));
  } finally { await app.close(); }
});

test('respiratory trends align actual times, distinguish zero from missing values and break across episodes', () => {
  const support = settings => ({ kind: 'respiratorySupport', status: 'Active', settings });
  const at = minute => `2026-12-04T07:${minute}:00Z`;
  const initial = { changedAt: at('00'), mode: 'Invasive mechanical ventilation', fio2: 60, peep: 8, tidalVolume: 420, setRate: 16 };
  const render = (...specialties) => respiratoryHistory({ specialties }, value => value);
  assert.doesNotMatch(render(), /resp-plot/);
  assert.doesNotMatch(render(support([initial])), /resp-plot/);
  const earlier = support([{ ...initial, changedAt: at('10'), fio2: 50, peep: 0 }, initial]);
  const later = support([{ ...initial, changedAt: at('40'), fio2: 45, peep: 6 },
    { changedAt: at('50'), mode: 'Nasal cannula', flow: 2, fio2: 40, by: '<Nurse>' }]);
  const html = render(later, earlier);
  const row = key => html.split(`data-resp-key="${key}"`)[1].split('</div>')[0];
  assert.match(row('fio2'), /40–60 %/);
  assert.match(row('fio2'), /cx="20%".*data-reading="50 ↓"/s);
  assert.match(row('fio2'), /data-point="2" data-reading="45"/, 'A separate episode starts a new comparison');
  assert.match(row('fio2'), /<strong>40 ↓<\/strong>/);
  assert.match(row('peep'), /data-reading="0 ↓"/);
  assert.match(row('peep'), /<strong>–<\/strong>/, 'A previous PEEP is not carried into the new mode');
  assert.match(row('flow'), /<strong>2<\/strong>/);
  assert.doesNotMatch(html, /data-resp-key="pressure"|NaN|Infinity|<Nurse>/);
  assert.match(html, /&lt;Nurse&gt;/);
  const gap = render(support([initial, { changedAt: at('10'), mode: 'Room air' }, { ...initial, changedAt: at('40') }]));
  assert.match(gap, /<path d="M0 16M100 16"/, 'A missing value leaves a gap even within one episode');
});

test('respiratory and medication displays preserve history and show actual stop time', () => {
  const settings = [
    { changedAt: '2026-12-08T07:00:00Z', mode: 'Invasive mechanical ventilation', fio2: 45, by: 'Nurse' },
    { changedAt: '2026-12-08T07:10:00Z', mode: 'Invasive mechanical ventilation', fio2: 40, by: 'Nurse' },
    { changedAt: '2026-12-08T07:30:00Z', mode: 'Nasal cannula', flow: 2, by: 'Nurse' },
  ];
  const record = { specialties: [{ kind: 'respiratorySupport', status: 'Stopped', settings, stoppedAt: '2026-12-08T07:45:00Z', stoppedBy: 'Doctor' }] };
  const chart = respiratoryHistory(record, value => value);
  assert.match(chart, /class="resp-mode">Respiratory support stopped/);
  assert.doesNotMatch(chart, /<strong>40/);
  const html = chart.slice(chart.indexOf('<ul'));
  assert.ok(html.indexOf('45 %') < html.indexOf('40 %') && html.indexOf('40 %') < html.indexOf('Nasal cannula'));
  assert.ok(html.indexOf('Nasal cannula') < html.indexOf('Respiratory support stopped'));
  assert.match(html, /2026-12-08T07:45:00Z.*Respiratory support stopped.*Doctor/);
  const legacy = respiratoryHistory({ specialties: [{ ...record.specialties[0], stoppedAt: null, stoppedBy: null, updatedAt: '2026-12-08T08:00:00Z', statusBy: 'Nurse' }] }, value => value);
  assert.match(legacy, /2026-12-08T08:00:00Z.*Respiratory support stopped.*Nurse/);
  assert.match(medicationStopBadge({ status: 'Stopped', stoppedAt: '09:45', end: '10:00' }, value => value), /Stopped.*09:45/);
  assert.equal(medicationStopBadge({ status: 'Active' }, value => value), '');
});

test('every specialty form, option, catalogue entry and study has an Estonian translation', () => {
  const keys = new Set([...groups.map(([, label]) => label), ...Object.values(catalogueTitles), ...Object.values(catalogueFields).flatMap(columns => columns.map(column => column[1])), ...Object.values(seedCatalogues).flatMap(items => items.map(item => item.label)), ...programmes.map(item => item.label)]);
  for (const item of studies) [item.label, item.sponsor, item.studyDrug, ...item.arms, ...item.visits.map(visit => visit[1])].filter(Boolean).forEach(key => keys.add(key));
  for (const definition of Object.values(kinds)) {
    [definition.title, definition.sign, definition.status, ...Object.entries(definition.transitions || {}).flat(2)].filter(Boolean).forEach(key => keys.add(key));
    for (const field of [...definition.fields, ...(definition.entries || [])]) { keys.add(field.label); for (const option of field.options || []) keys.add(field.labels?.[option] || option); }
    for (const [, label, to] of definition.messages || []) { keys.add(label); if (to !== 'court') keys.add(to); }
  }
  assert.deepEqual([...keys].filter(key => /\p{L}{2,}/u.test(key) && !/^[A-Z0-9/+-]+$/.test(key) && translate('et', key) === key), []);
});

test('a screening record links to one of the patient referrals', () => {
  const field = kinds.screening.fields.find(item => item.key === 'referralId');
  assert.deepEqual(optionsFor(field, { referrals: [{ id: 'R1', patientId: 'P', status: 'Requested', createdAt: '2026-12-01T10:00:00Z' }, { id: 'R2', patientId: 'Q', status: 'Requested' }], patientId: 'P' }).map(item => item[0]), ['R1']);
});

test('only nurses are observing nurses, and ending observation cancels its linked task', async () => {
 const field=kinds.observation.fields.find(field=>field.key==='nurseId');
 assert.deepEqual(optionsFor(field,{people:[{id:'D',name:'Doctor',role:'doctor'},{id:'N',name:'Nurse',role:'nurse'}]}),[['N','Nurse']]);
 const ehr=await fixture();try{
  const doctor=await ehr.as('demo-andres');
  let response=await doctor('/specialties','POST',{patientId:maya,encounterId:'current',kind:'observation',values:{start:'2026-12-04T10:30:00+02:00',observationLevel:'Continuous 1:1',orderedById:'demo-andres',nurseId:'demo-jaana',reason:'Observation follow-up'}});
  assert.equal(response.status,200,response.data.error);const item=latest(response.data,maya,'observation'),taskId=item.taskIds[0];assert.ok(taskId);
  response=await doctor(`/specialties/${item.id}/status`,'POST',{expectedVersion:item.version,to:'Ended',at:'2026-12-04T10:29:00+02:00'});
  assert.equal(response.status,400,'An explicit end before creation is invalid');
  response=await doctor(`/specialties/${item.id}/status`,'POST',{expectedVersion:item.version,to:'Ended'});
  assert.ok(Date.parse(latest(response.data,maya,'observation').endedAt)>=Date.parse(item.createdAt));
  assert.equal(response.status,200,response.data.error);const task=response.data.tasks.find(task=>task.id===taskId);assert.equal(task.status,'Cancelled');assert.equal(task.cancelledBy,'Andres Mägi');
 }finally{await ehr.close();}
});
