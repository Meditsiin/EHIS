import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecords } from '../ehr/model.js';
import { parsePersonalCode } from '../ehr/adt.js';
import { translate } from '../ehr/i18n.js';
import {
  seedCatalogues, checkCatalogue, checkValues, nrsScore, nutritionNeeds, intakeSummary, kitchenList, automaticMenu, dueDate, gestation, partogramAlerts, newbornCode,
  involuntaryState, disclosureContacts, relativeNoticeRecipients, courtNoticePayload, studyCandidates, studyVisits, screeningDue, specialtyTasks, specialtyBadges, modalityWorklist, optionsFor,
  kinds, groups, catalogueTitles, catalogueFields, studies, programmes, respiratoryTimeline, respiratoryText,
  checkEntry, checkFields, ctgRecord, kitchenDiet, nextCheckTime,
} from '../ehr/specialties.js';
import { rowPoints, dietState, dietOrderText, handoverSections, fluidBalance } from '../ehr/nursing.js';
import { courtNoticeText, respiratoryHistory } from '../ehr/specialties-view.js';
import { specialtyBody } from '../ehr/security.js';
import { medicationStopBadge } from '../ehr/views.js';
import { emergencyPatients as edPatients } from '../ehr/emergency.js';

test('relative notice recipient rules preserve legacy additional contacts and honor refusals', () => {
  const primary = { name: 'Demo Relative', phone: '+000 5550 1187' };
  const legacy = { name: 'Other Relative', phone: '+000 5550 1188' };
  const recipients = (nextOfKin, contacts) => relativeNoticeRecipients({ contact: { nextOfKin }, contacts });
  assert.deepEqual(recipients(primary, [legacy]), [legacy]);
  assert.deepEqual(recipients(primary, [{ ...primary }]), [], 'mere duplication cannot authorize next of kin');
  const first = { name: 'Fictional Contact', phone: '+372 5555 1111', information: 'Yes' };
  const middle = { name: 'Old name', phone: '55551111' };
  const refusal = { name: 'Old-name', phone: '55552222', information: 'No' };
  assert.deepEqual(recipients(first, [middle, refusal]), []);
  assert.deepEqual(recipients(refusal, [middle, first]), []);
  const duplicate = { ...primary, name: 'demo-relative', information: 'Yes' };
  const shared = { ...legacy, phone: primary.phone, information: 'No' };
  assert.deepEqual(disclosureContacts({ contact: { nextOfKin: primary }, contacts: [duplicate] }), [duplicate]);
  assert.deepEqual(disclosureContacts({ contact: { nextOfKin: primary }, contacts: [duplicate, shared] }).map(row => row.information), ['No', 'No']);
  assert.deepEqual(recipients(primary, [duplicate, shared]), []);
  assert.deepEqual(recipients({ ...primary, information: 'Yes' }, [legacy]), [{ ...primary, information: 'Yes' }, legacy]);
  assert.deepEqual(recipients({ ...primary, information: 'No' }, [{ name: 'demo-relative' }, legacy]), [legacy]);
  assert.deepEqual(recipients({ ...primary, information: 'Yes' }, [{ name: 'Different name', phone: '00055501187', information: 'No' }]), []);
});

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

test('involuntary treatment badges show the clock time, overdue legal steps, and only the end to a status-only copy', () => {
  const patient = { sex: 'Male', age: 30, unknown: true }, now = '2026-12-04T10:30:00+02:00';
  const episode = { id: 'SPC-INV', kind: 'involuntary', status: 'Active', authorId: 'D', values: { start: ago(30), basis: 'Emergency decision (up to 48 hours)', grounds: 'Danger to self' }, entries: [], messages: [] };
  const texts = item => specialtyBadges({ patient, specialties: [item] }, now).map(badge => [badge.text, badge.params?.time]);
  assert.deepEqual(texts(episode), [['Involuntary treatment: {hours} h left (until {time})', '05.12 04:30'], ['Relatives not notified: deadline passed', undefined], ['Independent assessment overdue', undefined]]);
  const done = { ...episode, entries: [{ examinerId: 'E' }], messages: [{ key: 'relativeNotice' }] };
  assert.deepEqual(texts(done), [['Involuntary treatment: {hours} h left (until {time})', '05.12 04:30']]);
  const statusOnly = { id: 'SPC-INV', kind: 'involuntary', status: 'Active', values: { start: ago(30) }, entries: [], messages: [], permittedUntil: '2026-12-20T21:59:00.000Z' };
  assert.deepEqual(specialtyBadges({ patient, specialties: [statusOnly] }, now).map(badge => [badge.text, badge.params]), [['Involuntary treatment until {date}', { date: '20.12' }]]);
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
    const doctor = await app.as('demo-andres'), psychiatrist = await app.as('demo-psychiatrist');
    await psychiatrist(`/patients/${leo}/access`, 'POST', { reason: { kind: 'consultation' } });
    const values = { start: ago(50), basis: 'Emergency decision (up to 48 hours)', courtId: 'harju', grounds: 'Acute psychosis with danger to others.' };
    let { data } = await psychiatrist('/specialties', 'POST', { patientId: leo, encounterId: 'current', kind: 'involuntary', values });
    let episode = latest(data, leo, 'involuntary');
    assert.equal(involuntaryState(episode).expired, true);
    assert.deepEqual(specialtyTasks(data.records, { id: 'demo-psychiatrist' }).map(task => task.text).filter(text => /Involuntary/.test(text)), ['Involuntary treatment time limit passed: end it or record a court order']);
    assert.equal((await psychiatrist(`/specialties/${episode.id}`, 'PUT', { expectedVersion: 1, values })).status, 409, 'continuing past the limit is blocked');
    ({ data } = await psychiatrist(`/specialties/${episode.id}/send`, 'POST', { expectedVersion: 1, message: 'courtNotice' }));
    assert.equal(latest(data, leo, 'involuntary').messages[0].to, 'Harju County Court (demo)');
    assert.equal((await psychiatrist(`/specialties/${episode.id}/extend`, 'POST', { expectedVersion: 2, courtOrder: '2-26-1234', until: '2027-06-01' })).status, 400, 'at most three months');
    assert.equal((await psychiatrist(`/specialties/${episode.id}/extend`, 'POST', { expectedVersion: 2, courtOrder: '2-26-1234' })).status, 400, 'the court order end date is entered, never assumed');
    assert.equal((await psychiatrist(`/specialties/${episode.id}/extend`, 'POST', { expectedVersion: 2, courtOrder: '2-26-1234', until: '2026-12-31', rulingAt: ago(-1) })).status, 400, 'the ruling is not in the future');
    ({ data } = await psychiatrist(`/specialties/${episode.id}/extend`, 'POST', { expectedVersion: 2, courtOrder: '2-26-1234', until: '2026-12-31', rulingAt: ago(2) }));
    episode = latest(data, leo, 'involuntary');
    assert.equal(involuntaryState(episode).expired, false);
    assert.equal(episode.extension.rulingAt, ago(2));
    assert.equal((await psychiatrist(`/specialties/${episode.id}/end`, 'POST', { expectedVersion: 3, time: ago(-0.01), reason: 'Too early' })).status, 400);
    ({ data } = await psychiatrist(`/specialties/${episode.id}/end`, 'POST', { expectedVersion: 3, time: ago(0.1), reason: 'Danger resolved' }));
    episode = latest(data, leo, 'involuntary');
    assert.deepEqual([episode.status, episode.messages.map(item => item.key)], ['Ended', ['courtNotice', 'endNotice']]);
    const endNotice = episode.messages.at(-1), { name, personalCode } = recordOf(data, leo).patient;
    assert.deepEqual(endNotice.payload, { kind: 'involuntary', patient: { name, personalCode }, start: values.start, endedAt: ago(0.1), courtOrder: '2-26-1234' });
    const disclosures = (await doctor(`/admin/audit?types=access&patient=${leo}`)).data.entries;
    const ending = disclosures.filter(entry => entry.action === 'record.notice' && entry.after.basis === 'Notice of ending involuntary treatment');
    assert.deepEqual(ending.map(entry => [entry.userId, entry.after.recipient]), [['demo-psychiatrist', 'Harju County Court (demo)']]);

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

test('involuntary treatment: psychiatry decides and assesses, the notice names a consenting relative, the records office sends the court notice and the patient is not discharged', async () => {
  const app = await fixture();
  try {
    const ward = await app.as('demo-andres'), psychiatrist = await app.as('demo-psychiatrist'), resident = await app.as('demo-psych-resident'), office = await app.as('demo-records'), edDoctor = await app.as('demo-mari');
    for (const user of [psychiatrist, resident]) await user(`/patients/${leo}/access`, 'POST', { reason: { kind: 'consultation' } });
    const values = { start: ago(1), basis: 'Emergency decision (up to 48 hours)', courtId: 'tartu', grounds: 'Severe depressive episode with persistent suicidal intent.', patientInformedAt: ago(0.9) };
    const create = (user, patientId = leo) => user('/specialties', 'POST', { patientId, encounterId: patientId === leo ? 'current' : null, kind: 'involuntary', values });
    const holding = await ward('/specialties', 'POST', { patientId: leo, encounterId: 'current', kind: 'restraint',
      values: { start: ago(2), method: 'Physical holding', orderedById: 'demo-andres', reason: 'Immediate danger.' } });
    assert.equal(holding.status, 200, holding.data.error);
    const restraint = latest(holding.data, leo, 'restraint');
    const closed = await ward(`/specialties/${restraint.id}/status`, 'POST', { expectedVersion: restraint.version, to: 'Ended', at: ago(1.9), reason: 'Calm', debrief: 'Staff & patient discussion' });
    assert.equal(closed.status, 200, closed.data.error);
    const ended = latest(closed.data, leo, 'restraint'), sheet = specialtyBody(ended, value => value);
    for (const text of [ago(2), ago(1.9), ended.endedBy, 'Calm', 'Staff &amp; patient discussion']) assert.ok(sheet.includes(text), text);
    assert.equal((await create(ward)).status, 403, 'a medical doctor does not decide on involuntary treatment');
    let { data } = await create(psychiatrist);
    let episode = latest(data, leo, 'involuntary');
    const assess = examinerId => resident(`/specialties/${episode.id}/entry`, 'POST', { expectedVersion: episode.version, entry: { time: ago(0.5), examinerId, assessment: 'Continued involuntary treatment is justified.' } });
    assert.equal((await assess('demo-psychiatrist')).status, 400, 'the deciding psychiatrist is not independent');
    assert.equal((await assess('demo-andres')).status, 400, 'the examiner is a psychiatry doctor');
    const byDecider = await psychiatrist(`/specialties/${episode.id}/entry`, 'POST', { expectedVersion: episode.version, entry: { time: ago(0.5), examinerId: 'demo-psych-resident', assessment: 'Continued involuntary treatment is justified.' } });
    assert.equal(byDecider.status, 403, 'the deciding psychiatrist cannot record the independent assessment for a colleague');
    ({ data } = await assess('demo-psych-resident'));
    episode = latest(data, leo, 'involuntary');
    assert.equal(involuntaryState(episode).assessed, true);

    // The relatives' notice goes only to a contact person the patient allows to be told, and is logged as a disclosure.
    const kin = { name: 'Sirje Example', relation: 'Parent', phone: '+000 5550 1187' };
    const saveKin = nextOfKin => ward(`/patients/${leo}/details/contact`, 'PUT', { value: { nextOfKin } });
    const blocked = { name: 'sirje-example', role: 'Contact person', relation: 'Parent', phone: '+000 5550 1188', information: 'No' };
    const contacts = [{ name: 'Kaido Example', role: 'Contact person', relation: 'Former partner', phone: '+372 5550 3302', information: 'No' }];
    assert.equal((await ward(`/patients/${leo}/details/contacts`, 'PUT', { value: contacts })).status, 200);
    const notice = recipient => psychiatrist(`/specialties/${episode.id}/send`, 'POST', { expectedVersion: episode.version, message: 'relativeNotice', ...(recipient ? { recipient } : {}) });
    for (const recipient of ['Kaido Example', 'Someone else', null]) assert.equal((await notice(recipient)).status, 400, String(recipient));
    assert.equal((await saveKin(kin)).status, 200);
    assert.equal((await notice(kin.name)).status, 400, 'Legacy primary without permission');
    assert.equal((await saveKin({ ...kin, information: true })).status, 400);
    assert.equal((await saveKin({ ...kin, information: 'Yes' })).status, 200);
    assert.equal((await ward(`/patients/${leo}/details/contacts`, 'PUT', { value: [...contacts, blocked] })).status, 200);
    assert.equal((await notice(kin.name)).status, 400, 'Matching name refusal wins despite different spelling and phone');
    assert.equal((await ward(`/patients/${leo}/details/contacts`, 'PUT', { value: contacts })).status, 200);
    assert.equal((await ward(`/patients/${leo}/details/contact`, 'PUT', { value: { email: 'demo@example.invalid' } })).status, 200);
    ({ data } = await notice(kin.name));
    episode = latest(data, leo, 'involuntary');
    assert.equal(episode.messages[0].to, 'Sirje Example');
    const log = (await ward(`/admin/audit?types=access&patient=${leo}`)).data.entries;
    assert.ok(log.some(entry => entry.action === 'record.notice' && entry.userId === 'demo-psychiatrist' && entry.after.recipient === 'Sirje Example'));

    // The records office reads the chart while the court notice is due, sees the task and sends the notice; it changes nothing else.
    ({ data } = await office('/workspace'));
    assert.deepEqual(specialtyTasks(data.records, data.currentUser).map(task => [task.patientId, task.text]), [[leo, 'Send the court notice and apply for a court order']]);
    assert.equal((await office(`/specialties/${episode.id}/end`, 'POST', { expectedVersion: episode.version, time: ago(0), reason: 'No reason' })).status, 403);
    assert.equal((await office(`/specialties/${episode.id}/send`, 'POST', { expectedVersion: episode.version, message: 'relativeNotice', recipient: 'Sirje Example' })).status, 403);
    ({ data } = await office(`/specialties/${episode.id}/send`, 'POST', { expectedVersion: episode.version, message: 'courtNotice' }));
    const sent = latest(data, leo, 'involuntary').messages.at(-1);
    assert.equal(sent.to, 'Tartu County Court (demo)');
    assert.deepEqual(sent.payload.restraints, [{ start: ago(2), endedAt: ago(1.9), method: 'Physical holding' }]);
    assert.equal(sent.payload.values.patientInformedAt, values.patientInformedAt);
    assert.equal(sent.payload.entries[0].assessment, undefined, 'the court notice lists assessors, not assessment narratives');
    assert.deepEqual(episode.messages[0].payload, { kind: 'involuntary', patient: { name: recordOf(data, leo).patient.name }, start: values.start });
    const audit = (await ward(`/admin/audit?types=access&patient=${leo}`)).data.entries;
    assert.ok(audit.some(entry => entry.action === 'record.notice' && entry.userId === 'demo-records' && entry.after.recipient === sent.to));
    const unrelated = [{ encounterId: 'other' }, { patientId: maya }, { status: 'Entered in error' }, { values: { start: ago(26) } }, { values: { start: ago(-1) } }];
    const chart = { patient: recordOf(data, leo).patient, specialties: [ended, ...unrelated.map(change => ({ ...ended, ...change }))] };
    assert.deepEqual(courtNoticePayload(episode, chart, sent.sentAt), sent.payload);
    const spanning = { ...ended, values: { ...ended.values, start: ago(0.8) }, endedAt: ago(0.7) };
    const then = { ...chart, specialties: [spanning] };
    for (const cutoff of [courtNoticePayload({ ...episode, endedAt: ago(0.75) }, then, sent.sentAt), courtNoticePayload(episode, then, ago(0.75))]) {
      assert.equal(cutoff.restraints[0].endedAt, null);
      assert.deepEqual(cutoff.entries, []);
    }
    const legacy = { ...sent, payload: { values: { ...values, grounds: 'Original grounds' }, entries: [] } };
    const legacyText = courtNoticeText({ ...episode, messages: [legacy] }, chart, String, []);
    assert.match(legacyText, /Original grounds/);
    assert.ok(legacyText.includes(sent.to));
    for (const omitted of [chart.patient.name, values.grounds, ended.endedAt, episode.author, sent.payload.permittedUntil]) assert.ok(!legacyText.includes(omitted), omitted);
    const savedText = courtNoticeText({ ...episode, messages: [sent] }, {}, String, []);
    assert.ok(savedText.includes(ended.endedAt) && savedText.includes(values.grounds));
    assert.deepEqual(courtNoticePayload({ ...episode, encounterId: null }, { ...chart, specialties: [{ ...ended, encounterId: null }] }).restraints, []);

    // Leaving the hospital waits until the treatment is ended; a transfer between wards or hospitals is not a discharge.
    const stay = recordOf((await ward('/workspace')).data, leo).encounters.find(item => item.status === 'Active');
    for (const destination of ['Home', 'At own request']) {
      const response = await ward(`/patients/${leo}/encounters/${stay.id}/discharge`, 'POST', { destination, confirmWarnings: true, explanations: 'Risks explained.', followUp: 'Psychiatry.' });
      assert.equal(response.status, 409, destination);
      assert.match(response.data.error, /involuntary/);
    }
    const waiting = new Set(edPatients((await edDoctor('/workspace')).data.records).map(entry => entry.record.patient.id));
    const arrival = edPatients((await edDoctor('/emergency/arrivals', 'POST', { unknown: { name: 'Unknown woman, about 30', sex: 'Female', age: 30 }, expected: false, time: ago(0.5), arrivalMode: 'Ambulance', careLevel: 'General', complaint: 'Overdose', flags: [] })).data.records).find(entry => !waiting.has(entry.record.patient.id));
    const patientId = arrival.record.patient.id, depart = (visit, body) => edDoctor(`/emergency/${patientId}/${arrival.encounter.id}/depart`, 'POST', { expectedVersion: visit.version, wristband: patientId, confirmWarnings: true, ...body });
    await psychiatrist(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'consultation' } });
    assert.equal((await create(psychiatrist, patientId)).status, 200);
    assert.equal((await depart(arrival.visit, { disposition: 'Home' })).status, 409);
    const admitted = await depart(arrival.visit, { disposition: 'Admitted to ward', ward: 'Ward 4B', reason: 'Paracetamol overdose', responsibleUserId: 'demo-andres' });
    assert.equal(admitted.status, 200, admitted.data.error);
  } finally { await app.close(); }
});

test('leave from the ward: authorised ahead, on leave while away, overdue in red, closed on return', () => {
  const now = '2026-12-04T10:30:00+02:00', later = hours => new Date(Date.parse(now) + hours * 3600000).toISOString();
  const leaveValues = { type: 'Escorted leave', from: later(1), until: later(3), escort: 'Sirje Example, mother', authorisedById: 'demo-andres', conditions: null };
  assert.equal(checkValues('leave', leaveValues, { now }).until, later(3), 'leave may be authorised for a later time');
  assert.throws(() => checkValues('leave', { ...leaveValues, until: later(0.5) }, { now }), /end after it starts/);
  const leave = (status, events, at = later(2)) => specialtyBadges({ patient: { sex: 'Female', age: 34, unknown: true }, specialties: [{ id: 'SPC-LEAVE', kind: 'leave', status, values: leaveValues, entries: events.map(([event, hours]) => ({ event, time: later(hours) })) }] }, at).filter(badge => badge.id === 'SPC-LEAVE').map(badge => badge.text);
  assert.deepEqual(leave('Active', []), [], 'authorised, not yet left');
  assert.deepEqual(leave('Active', [['Left the ward', 1]]), ['On leave until {time}']);
  assert.deepEqual(leave('Active', [['Left the ward', 1]], later(4)), ['Did not return from leave']);
  assert.deepEqual(leave('Active', [['Left the ward', 1], ['Returned to the ward', 1.8]]), []);
  assert.deepEqual(leave('Returned from leave', [['Left the ward', 1]]), []);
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

test('only nurses and care assistants are observers, and ending observation cancels its linked task', async () => {
 const field=kinds.observation.fields.find(field=>field.key==='nurseId');
 assert.deepEqual(optionsFor(field,{people:[{id:'D',name:'Doctor',role:'doctor'},{id:'N',name:'Nurse',role:'nurse'},{id:'C',name:'Sitter',role:'care-assistant'}]}),[['N','Nurse'],['C','Sitter']]);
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

test('checked observation orders keep their clinical terms when the assigned nurse changes', async t => {
  const ehr = await fixture();
  t.after(() => ehr.close());
  const doctor = await ehr.as('demo-andres'), nurse = await ehr.as('demo-jaana'), sitter = await ehr.as('demo-hooldaja');
  const start = '2026-12-04T10:20:00+02:00';
  const create = async values => doctor('/specialties', 'POST', { patientId: maya, encounterId: 'current', kind: 'observation', values });
  const result = await create({ start, observationLevel: 'Continuous 1:1', observationMinutes: 15,
    nurseId: 'demo-hooldaja', orderedById: 'demo-andres', reason: 'Observation on transfer' });
  assert.equal(result.status, 200, result.data.error);
  const original = latest(result.data, maya, 'observation'), path = '/specialties/' + original.id;
  const observation = '  Present at bedside. Resting, breathing visible.\n' +
    'Previous scheduled check missed during an emergency transfer. Inform the on-call nurse and continue checks every fifteen minutes.  ';
  const enter = note => sitter(path + '/entry', 'POST', { expectedVersion: original.version,
    entry: { time: '2026-12-04T10:25:00+02:00', observation: note } });
  assert.equal((await enter('a'.repeat(4001))).status, 400);
  const logged = await enter(observation);
  assert.equal(logged.status, 200, logged.data.error);
  const seen = latest(logged.data, maya, 'observation');
  const edit = (user, fields, version = seen.version) => user(path, 'PUT', {
    expectedVersion: version, values: { ...original.values, ...fields },
  });
  for (const fields of [{ start: '2026-12-04T10:24:00+02:00' }, { observationLevel: 'Intermittent checks' },
    { observationMinutes: 30 }, { orderedById: 'demo-eleri' }]) {
    const changed = await edit(doctor, fields);
    assert.equal(changed.status, 409, changed.data.error);
    assert.match(changed.data.error, /End this observation order/);
  }
  const transfer = { nurseId: 'demo-jaana' };
  assert.equal((await edit(sitter, transfer)).status, 403);
  assert.equal((await edit(nurse, transfer, original.version)).status, 409);
  const moved = await edit(nurse, transfer);
  assert.equal(moved.status, 200, moved.data.error);
  const next = latest(moved.data, maya, 'observation');
  assert.equal(next.values.nurseId, 'demo-jaana');
  assert.equal(next.values.observationLevel, 'Continuous 1:1');
  assert.equal(next.entries[0].observation, observation);
  assert.equal(moved.data.tasks.find(task => task.id === next.taskIds[0]).assignedTo, 'demo-jaana');
  const ended = await doctor(path + '/status', 'POST', { expectedVersion: next.version, to: 'Ended' });
  assert.equal(ended.status, 200, ended.data.error);
  const newOrder = await create({ ...next.values, start: '2026-12-04T10:30:00+02:00', observationLevel: 'Intermittent checks' });
  assert.equal(newOrder.status, 200, newOrder.data.error);
  assert.notEqual(latest(newOrder.data, maya, 'observation').id, original.id);
});

test('an observation level change ends the current order at the new start and moves the observer in one step', async t => {
  const ehr = await fixture();
  t.after(() => ehr.close());
  const doctor = await ehr.as('demo-andres'), nurse = await ehr.as('demo-jaana'), sitter = await ehr.as('demo-hooldaja');
  const created = await doctor('/specialties', 'POST', { patientId: maya, encounterId: 'current', kind: 'observation', values: {
    start: '2026-12-04T09:00:00+02:00', observationLevel: 'Continuous 1:1', orderedById: 'demo-andres', nurseId: 'demo-hooldaja', reason: 'Suicide risk' } });
  assert.equal(created.status, 200, created.data.error);
  const original = latest(created.data, maya, 'observation');
  const checked = await sitter(`/specialties/${original.id}/entry`, 'POST', { expectedVersion: original.version, entry: { time: '2026-12-04T09:30:00+02:00', observation: 'At bedside, calm.' } });
  assert.equal(checked.status, 200, checked.data.error);
  const current = latest(checked.data, maya, 'observation');
  const values = { ...current.values, start: '2026-12-04T10:15:00+02:00', observationLevel: 'Intermittent checks', observationMinutes: 15 };
  const change = (user, body) => user(`/specialties/${original.id}/change-level`, 'POST', body);
  assert.equal((await change(sitter, { expectedVersion: current.version, values })).status, 403, 'the sitter charts checks but does not order them');
  assert.equal((await change(doctor, { expectedVersion: original.version, values })).status, 409, 'a stale version is refused');
  assert.equal((await change(doctor, { expectedVersion: current.version, values: { ...current.values, start: values.start } })).status, 400, 'the same level is not a change');
  assert.equal((await change(doctor, { expectedVersion: current.version, values: { ...values, start: '2026-12-04T08:00:00+02:00' } })).status, 400, 'the new level cannot start before the current order');
  const changed = await change(doctor, { expectedVersion: current.version, values });
  assert.equal(changed.status, 200, changed.data.error);
  const rows = recordOf(changed.data, maya).specialties.filter(item => item.kind === 'observation');
  const ended = rows.find(item => item.id === original.id), next = rows.find(item => item.id === ended.replacedBy);
  assert.deepEqual([ended.status, ended.endedAt, ended.entries.length, ended.values.observationLevel], ['Ended', new Date(values.start).toISOString(), 1, 'Continuous 1:1']);
  assert.deepEqual([next.status, next.values.observationLevel, next.values.observationMinutes, next.values.nurseId, next.replaces, next.entries.length], ['Active', 'Intermittent checks', 15, 'demo-hooldaja', original.id, 0]);
  assert.equal(changed.data.tasks.find(task => task.id === current.taskIds[0]).status, 'Cancelled');
  assert.equal(changed.data.tasks.find(task => task.id === next.taskIds[0]).assignedTo, 'demo-hooldaja');
  assert.equal((await change(doctor, { expectedVersion: ended.version, values: { ...values, observationMinutes: 30 } })).status, 409, 'an ended order cannot change level again');

  // A bedside check is corrected by its author (or a writer of the order); another person's check is not the sitter's to correct.
  let response = await sitter(`/specialties/${next.id}/entry`, 'POST', { expectedVersion: next.version, entry: { time: '2026-12-04T10:20:00+02:00', observation: 'Asleep' } });
  response = await nurse(`/specialties/${next.id}/entry`, 'POST', { expectedVersion: latest(response.data, maya, 'observation').version, entry: { time: '2026-12-04T10:25:00+02:00', observation: 'Awake' } });
  assert.equal(response.status, 200, response.data.error);
  const version = latest(response.data, maya, 'observation').version;
  const correct = (user, index, reason = 'Incomplete note') => user(`/specialties/${next.id}/entry-correct`, 'POST', { expectedVersion: version, index, entry: { time: '2026-12-04T10:20:00+02:00', observation: 'Asleep, breathing regular' }, reason });
  assert.equal((await correct(sitter, 1)).status, 403);
  assert.equal((await correct(sitter, 0, '')).status, 400, 'a correction needs a reason');
  response = await correct(sitter, 0);
  assert.equal(response.status, 200, response.data.error);
  const fixed = latest(response.data, maya, 'observation').entries[0];
  assert.deepEqual([fixed.observation, fixed.by, fixed.corrected.reason, fixed.corrected.by], ['Asleep, breathing regular', 'Malle Jõe', 'Incomplete note', 'Malle Jõe']);
});

test('CTG entries reach the flowsheet read-only from the pregnancy or running labour record and need a baseline and a category', () => {
  const pregnancy = { kind: 'pregnancy', status: 'Active', entries: [{ time: ago(3), systolic: 158, diastolic: 104, fetalHeart: 142 }, { time: ago(1), systolic: 160, diastolic: 106, fetalHeart: 150, ctgCategory: 'Pathological' }] };
  const record = { patient: { id: nora }, vitals: [], specialties: [pregnancy, { kind: 'labour', status: 'Entered in error', entries: [{ time: ago(2), systolic: 190 }] }] };
  const bp = rowPoints('bp', { record }, ago(6), ago(0));
  assert.deepEqual(bp.map(point => point.text), ['158/104', '160/106'], 'an entered-in-error record is left out');
  assert.ok(bp.every(point => point.source === 'Pregnancy record' && !point.vitalsId), 'read-only, sourced from the pregnancy record');
  assert.deepEqual(rowPoints('ctg', { record }, ago(6), ago(0)).map(point => [point.label, point.warning]), [['Pathological CTG', 'Needs urgent review']]);
  const running = { kind: 'labour', status: 'Active', entries: [] };
  assert.deepEqual([ctgRecord(record), ctgRecord({ specialties: [pregnancy, running] })], [pregnancy, running], 'labour takes the CTG while it runs');
  assert.throws(() => checkEntry('pregnancy', { time: ago(0), fetalHeart: 140, ctgDecelerations: 'None' }), /baseline fetal heart rate and the CTG category/);
  assert.throws(() => checkEntry('labour', { time: ago(0), fetalHeart: 140 }), /Cervical dilatation/, 'a labour entry without a CTG needs the dilatation');
  assert.ok(checkEntry('labour', { time: ago(0), fetalHeart: 140, ctgCategory: 'Normal' }));
  assert.throws(() => checkFields(kinds.postnatal.entries, { time: ago(1), lochia: 'Green' }), /Check/);
});

test('each ventilator mode keeps and requires only its own settings', () => {
  const ventilated = { changedAt: ago(1), mode: 'Invasive mechanical ventilation', peep: 5, fio2: 35, tidalVolume: 500, setRate: 16, pressureSupport: 5 };
  const psv = checkValues('respiratorySupport', { ...ventilated, ventilatorMode: 'PSV' });
  assert.deepEqual([psv.pressureSupport, psv.tidalVolume, psv.setRate], [5, null, null]);
  assert.equal(respiratoryText(psv), 'Invasive mechanical ventilation · PSV · PS 5 cmH₂O · PEEP 5 cmH₂O · FiO₂ 35 %');
  assert.deepEqual((({ setRate, tidalVolume, pressureSupport }) => [setRate, tidalVolume, pressureSupport])(checkValues('respiratorySupport', { ...ventilated, ventilatorMode: 'PCV', tidalVolume: null })), [16, null, null]);
  for (const [ventilatorMode, missing] of [['PSV', 'pressureSupport'], ['VCV', 'tidalVolume']]) {
    assert.throws(() => checkValues('respiratorySupport', { ...ventilated, ventilatorMode, [missing]: null }), /invasive ventilation settings/, ventilatorMode);
  }
  assert.equal(checkValues('respiratorySupport', { changedAt: ago(1), mode: 'CPAP', pressure: 8, fio2: 40, pressureSupport: 5 }).pressureSupport, null, 'pressure support belongs to invasive ventilation');
});

test('IDDSI levels reach the kitchen and the handover; a later nil-by-mouth stop keeps the kitchen order until it starts', () => {
  const at = (day, clock) => new Date(`2026-12-0${day}T${clock}:00+02:00`).toISOString(), midnight = at(5, '00:00');
  const order = { id: 'SPC-T', kind: 'dietOrder', status: 'Active', createdAt: at(3, '08:00'), values: { restrictions: ['soft'], textureLevel: '5', drinkLevel: '2', menuId: null, meals: ['breakfast', 'lunch', 'dinner'], supplementId: null, from: '2026-12-01', note: null } };
  const record = { ...patientRecords.find(item => item.patient.id === maya), specialties: [order] };
  assert.deepEqual((({ texture, drinks }) => [texture, drinks])(kitchenDiet(record, '2026-12-04')), ['IDDSI 5 Minced and moist', 'IDDSI 2 Mildly thick']);
  const plan = handoverSections(record, { entries: [], since: at(4, '07:00'), now: at(4, '10:00') }).find(section => section.id === 'plan');
  assert.deepEqual(plan.lines[0], { text: 'Diet order: {diet}', params: { diet: dietOrderText(record, at(4, '10:00')) } });

  const stopping = { ...record, specialties: [{ ...order, stopsAt: midnight, stoppedByNursingId: 'NUR-1' }] };
  assert.deepEqual([kitchenDiet(stopping, '2026-12-04').ordered, kitchenDiet(stopping, '2026-12-05').ordered], [true, false], 'today’s meals are still ordered; tomorrow’s are not');
  const entries = [{ id: 'NUR-1', kind: 'diet', patientId: maya, diet: 'Nil by mouth', from: midnight, recordedAt: at(4, '10:30'), status: 'Recorded' }];
  const before = dietState(stopping, entries, at(4, '22:00')), after = dietState(stopping, entries, at(5, '01:00'));
  assert.deepEqual([before.nilByMouth, before.upcoming?.id, before.order?.id], [false, 'NUR-1', 'SPC-T']);
  assert.deepEqual([after.nilByMouth, after.instruction?.id, after.order], [true, 'NUR-1', null]);
});

test('API: midwives record CTG and postnatal checks; diet orders, intake and nil-by-mouth stops follow each job’s rights and are audited', async () => {
  const app = await fixture();
  try {
    const midwife = await app.as('demo-maret'), physio = await app.as('demo-katrin'), nurse = await app.as('demo-jaana'), admin = await app.as('demo-andres');
    await midwife(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } });
    const entry = (user, id, version, values) => user(`/specialties/${id}/entry`, 'POST', { expectedVersion: version, entry: values });
    const pregnancy = latest((await midwife('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'pregnancy', values: { lmp: '2026-04-20', gravida: 1, para: 0 } })).data, nora, 'pregnancy');
    const ctg = { time: ago(0.5), fetalHeart: 140, contractions: 0, ctgVariability: '5–25 bpm', ctgAccelerations: 'Yes', ctgDecelerations: 'None', ctgCategory: 'Normal' };
    assert.equal((await entry(midwife, pregnancy.id, 1, { ...ctg, fetalHeart: 300 })).status, 400, 'baseline in range');
    assert.equal((await entry(midwife, pregnancy.id, 1, { ...ctg, ctgCategory: null })).status, 400, 'a CTG needs its category');
    assert.equal((await entry(physio, pregnancy.id, 1, ctg)).status, 403, 'a physiotherapist records no CTG');
    let response = await entry(midwife, pregnancy.id, 1, ctg);
    assert.deepEqual(rowPoints('ctg', { record: recordOf(response.data, nora) }, ago(1), ago(-0.1)).map(point => point.label), ['Normal CTG']);
    const labour = latest((await midwife('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'labour', values: { onset: 'Induced', start: ago(1) } })).data, nora, 'labour');
    response = await entry(midwife, labour.id, 1, { time: ago(0.2), fetalHeart: 110, ctgVariability: '<5 bpm', ctgAccelerations: 'No', ctgDecelerations: 'Late', ctgCategory: 'Pathological' });
    assert.equal(ctgRecord(recordOf(response.data, nora)).id, labour.id);
    const history = (await midwife(`/patients/${nora}/history`)).data.history.filter(item => item.entityId === labour.id);
    assert.ok(history.some(item => item.after?.entries?.at(-1)?.ctgCategory === 'Pathological'), 'the CTG entry is in the revision history');
    const postnatal = latest((await midwife('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'postnatal', values: { feedingPlan: 'Expressing for the neonatal unit' } })).data, nora, 'postnatal');
    assert.equal((await entry(midwife, postnatal.id, postnatal.version, { time: ago(0.5), uterineTone: 'Soft (boggy)', lochia: 'Heavy', expressedMl: 10, milkToNicu: true })).status, 200);
    assert.equal((await midwife('/specialties', 'POST', { patientId: nora, encounterId: 'current', kind: 'postnatal', values: {} })).status, 409, 'one open postnatal record');

    // The speech therapist orders the diet texture; the care assistant charts intake into the fluid balance.
    const slt = await app.as('demo-slt'), assistant = await app.as('demo-hooldaja');
    await slt(`/patients/${leo}/access`, 'POST', { reason: { kind: 'treatment' } });
    const diet = { patientId: leo, encounterId: 'current', kind: 'dietOrder', values: { restrictions: [], textureLevel: '4', drinkLevel: '3', meals: ['lunch'], from: '2026-12-04', note: 'Supervised, upright' } };
    assert.equal((await slt('/specialties', 'POST', { ...diet, values: { ...diet.values, textureLevel: '9' } })).status, 400, 'no such IDDSI level');
    for (const user of [physio, assistant]) assert.equal((await user('/specialties', 'POST', diet)).status, 403);
    assert.equal((await slt('/specialties', 'POST', { patientId: leo, encounterId: 'current', kind: 'nutritionPlan', values: {} })).status, 403, 'the nutrition plan is the dietitian’s');
    response = await slt('/specialties', 'POST', diet);
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual((({ texture, drinks }) => [texture, drinks])(kitchenDiet(recordOf(response.data, leo), '2026-12-04')), ['IDDSI 4 Puréed', 'IDDSI 3 Moderately thick']);
    const intake = { time: '2026-12-04T10:00:00+02:00', meal: 'breakfast', eatenPercent: '25', oralMl: 150, enteredBy: 'Staff' };
    assert.equal((await entry(assistant, 'SPC-MAYA-PLAN', 1, { ...intake, oralMl: -5 })).status, 400);
    response = await entry(assistant, 'SPC-MAYA-PLAN', 1, intake);
    assert.equal(response.status, 200, response.data.error);
    assert.equal(fluidBalance(recordOf(response.data, maya), [], '2026-12-04T09:00:00+02:00', '2026-12-04T10:30:00+02:00').byRoute.Oral, 150);

    // Nil by mouth from midnight keeps the diet order until then; a diet before it cancels the stop; entered in error reinstates a stopped order.
    const midnight = '2026-12-04T22:00:00.000Z', orderOf = data => recordOf(data, maya).specialties.find(item => item.id === 'SPC-MAYA-DIET');
    const npo = (stopReason = 'Theatre tomorrow') => nurse(`/nursing/patients/${maya}/diet`, 'POST', { diet: 'Nil by mouth', from: midnight, note: 'Fasting from midnight', stopReason });
    assert.equal((await npo(' ')).status, 400, 'a scheduled stop needs a reason');
    assert.equal(orderOf((await nurse('/workspace')).data).stopsAt, undefined, 'a refused request schedules nothing');
    response = await npo();
    assert.deepEqual((({ status, stopsAt, statusReason }) => [status, stopsAt, statusReason])(orderOf(response.data)), ['Active', midnight, 'Theatre tomorrow']);
    response = await nurse(`/nursing/patients/${maya}/diet`, 'POST', { diet: 'Normal diet', from: '2026-12-04T10:30:00+02:00' });
    assert.equal(orderOf(response.data).stopsAt, undefined, 'operation cancelled: the order continues');
    const scheduled = (await npo()).data.nursing.entries.at(-1);
    const clock = (await admin('/clock')).data;
    assert.equal((await admin('/admin/clock', 'PUT', { mode: 'fixed', now: '2026-12-05T01:00', expectedVersion: clock.version })).status, 200);
    assert.equal(orderOf((await nurse('/workspace')).data).status, 'Stopped');
    response = await nurse(`/nursing/entries/${scheduled.id}/error`, 'POST', {});
    assert.deepEqual((({ status, reinstatedBy }) => [status, reinstatedBy])(orderOf(response.data)), ['Active', 'Jaana Ilves']);
    assert.equal((await nurse(`/nursing/entries/${scheduled.id}/error`, 'POST', {})).status, 409, 'only once');
    const actions = (await nurse(`/patients/${maya}/history`)).data.history.map(item => item.action);
    for (const action of ['specialty.stop-scheduled-by-nil-by-mouth', 'specialty.stop-cancelled', 'specialty.reinstated']) assert.ok(actions.includes(action), action);
  } finally { await app.close(); }
});

test('API: only the social worker records a child-protection notification, sends the notice and adds later contacts', async () => {
  const app = await fixture();
  try {
    const social = await app.as('demo-social'), nurse = await app.as('demo-jaana');
    await social(`/patients/${maya}/access`, 'POST', { reason: { kind: 'treatment' } });
    const values = { children: 'Daughter 9, son 6', carer: 'Grandmother', carerPhone: '+372 5550 0000', notifiedAt: ago(1), municipality: 'Taara vald (demo)', officer: 'Child protection officer (demo)', method: 'Phone', concern: 'Children were alone at home.' };
    const body = { patientId: maya, encounterId: 'current', kind: 'childProtection', values };
    let response = await nurse('/specialties', 'POST', body);
    assert.deepEqual([response.status, response.data.error], [403, 'Only social workers can record this.']);
    assert.equal((await social('/specialties', 'POST', { ...body, values: { ...values, method: 'Letter' } })).status, 400, 'a listed notification method');
    response = await social('/specialties', 'POST', body);
    assert.equal(response.status, 200, response.data.error);
    const record = latest(response.data, maya, 'childProtection');
    assert.equal((await nurse(`/specialties/${record.id}/entry`, 'POST', { expectedVersion: 1, entry: { time: ago(0.5), contact: 'Called' } })).status, 403, 'a nurse adds no contact');
    response = await social(`/specialties/${record.id}/send`, 'POST', { expectedVersion: 1, message: 'childProtectionNotice' });
    assert.equal(recordOf(response.data, maya).specialties.find(item => item.id === record.id).messages[0].to, 'Local government child protection (demo)');
    response = await social(`/specialties/${record.id}/entry`, 'POST', { expectedVersion: 2, entry: { time: ago(0.5), contact: 'Children stay with the grandmother; network meeting agreed.' } });
    assert.equal(response.status, 200, response.data.error);
  } finally { await app.close(); }
});

test('a missed observation check is overdue for the observer, the author and the nurses of the ward', () => {
  const now = '2026-12-04T10:30:00+02:00';
  const item = { id: 'SPC-OBS', kind: 'observation', status: 'Active', authorId: 'D', values: { start: '2026-12-04T09:30:00+02:00', observationLevel: 'Intermittent checks', observationMinutes: 15, nurseId: 'C' }, entries: [{ time: '2026-12-04T10:00:00+02:00' }] };
  const record = item => ({ patient: { id: 'P', location: { ward: 'Ward 4B' } }, encounters: [], specialties: [item] });
  const due = (user, chart = record(item)) => specialtyTasks([chart], user, now).filter(task => task.text === 'Observation check overdue').map(task => task.time);
  for (const user of [{ id: 'C', role: 'care-assistant' }, { id: 'D', role: 'doctor' }, { id: 'N', role: 'nurse', wardId: '4b' }]) assert.deepEqual(due(user), ['2026-12-04T08:15:00.000Z'], user.id);
  for (const user of [{ id: 'X', role: 'nurse', wardId: '3a' }, { id: 'Y', role: 'doctor' }]) assert.deepEqual(due(user), [], user.id);
  assert.ok(specialtyBadges(record(item), now).some(badge => badge.text === 'Observation check overdue' && badge.tone === 'red'));
  const charted = record({ ...item, entries: [...item.entries, { time: '2026-12-04T10:20:00+02:00' }] });
  assert.deepEqual(due({ id: 'C' }, charted), [], 'a check within the interval');
  assert.ok(!specialtyBadges(charted, now).some(badge => badge.text === 'Observation check overdue'));
  assert.deepEqual(due({ id: 'C' }, record({ ...item, status: 'Ended' })), [], 'an ended record');
});

test('API: the care assistant charts restraint checks but neither starts nor ends it; the task follows the observer and the end keeps its real time', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), assistant = await app.as('demo-hooldaja');
    const body = { patientId: maya, encounterId: 'current', kind: 'restraint', values: { start: '2026-12-04T10:18:00+02:00', method: 'Physical holding', observationMinutes: 15, orderedById: 'demo-andres', nurseId: 'demo-jaana', reason: 'Leaving while lacking capacity', participants: 'Two security guards (demo), Jaana Ilves' } };
    assert.equal((await assistant('/specialties', 'POST', body)).status, 403);
    let response = await doctor('/specialties', 'POST', body);
    assert.equal(response.status, 200, response.data.error);
    let item = latest(response.data, maya, 'restraint');
    assert.deepEqual(specialtyBadges(recordOf(response.data, maya)).find(badge => badge.id === item.id), { text: 'Restraint: {method}', params: { method: 'Physical holding' }, tone: 'red', id: item.id });
    const first = item.taskIds[0];
    const task = response.data.tasks.find(task => task.id === first);
    assert.equal(task.specialtyObservationId, item.id);
    assert.equal(task.dueAt, new Date('2026-12-04T10:33:00+02:00').toISOString());
    const version = { expectedVersion: task.version };
    for (const [path, payload] of [
      [`/tasks/${first}/assign`, { ...version, assignedTo: 'demo-hooldaja' }],
      [`/tasks/${first}/complete`, { ...version, outcome: 'Observed' }],
      ['/tasks/complete', { items: [{ id: first, ...version, outcome: 'Observed' }] }],
    ]) {
      const denied = await doctor(path, 'POST', payload);
      assert.equal(denied.status, 409, denied.data.error);
    }
    response = await doctor(`/specialties/${item.id}`, 'PUT', { expectedVersion: item.version, values: { ...item.values, nurseId: 'demo-hooldaja' } });
    assert.equal(response.status, 200, response.data.error);
    item = latest(response.data, maya, 'restraint');
    assert.equal(response.data.tasks.find(task => task.id === first).status, 'Cancelled');
    assert.equal(response.data.tasks.find(task => task.id === item.taskIds[0]).assignedTo, 'demo-hooldaja', 'the care assistant observer holds the task');
    const check = checks => assistant(`/specialties/${item.id}/entry`, 'POST', { expectedVersion: item.version, entry: { time: '2026-12-04T10:20:00+02:00', checks, observation: ' Calmer  ' } });
    assert.equal((await check(['Pulse oximetry'])).status, 400, 'a listed check');
    response = await check(['Breathing', 'Circulation of limbs', 'Skin']);
    assert.equal(response.status, 200, response.data.error);
    item = latest(response.data, maya, 'restraint');
    assert.equal(item.entries.at(-1).observation, ' Calmer  ');
    assert.equal(response.data.tasks.find(task => task.id === item.taskIds[0]).dueAt, new Date('2026-12-04T10:35:00+02:00').toISOString());
    response = await assistant(`/specialties/${item.id}/entry`, 'POST', { expectedVersion: item.version, entry: { time: '2026-12-04T10:19:00+02:00', checks: ['Breathing'], observation: 'Backfilled earlier check' } });
    assert.equal(response.status, 200, response.data.error);
    item = latest(response.data, maya, 'restraint');
    assert.equal(response.data.tasks.find(task => task.id === item.taskIds[0]).dueAt, new Date('2026-12-04T10:35:00+02:00').toISOString(), 'A backfilled check leaves the next due time anchored to the latest observation.');
    const end = (user, at, extra = {}) => user(`/specialties/${item.id}/status`, 'POST', { expectedVersion: item.version, to: 'Ended', at, ...extra });
    assert.equal((await end(assistant, '2026-12-04T10:24:00+02:00')).status, 403);
    assert.equal((await end(doctor, '2026-12-04T10:17:00+02:00')).status, 400, 'not before the start');
    response = await end(doctor, '2026-12-04T10:24:00+02:00', { reason: 'Calm', debrief: 'Debrief with the patient and staff at 10:45' });
    assert.equal(response.status, 200, response.data.error);
    const ended = latest(response.data, maya, 'restraint');
    assert.deepEqual([ended.endedAt, ended.debrief], [new Date('2026-12-04T10:24:00+02:00').toISOString(), 'Debrief with the patient and staff at 10:45']);
    assert.equal(response.data.tasks.find(task => task.id === item.taskIds[0]).status, 'Cancelled');
  } finally { await app.close(); }
});

test('API: a nurse can add one dated debrief to an ended restraint', async () => {
  const app = await fixture();
  try {
    const nurse = await app.as('demo-jaana'), assistant = await app.as('demo-hooldaja'), outsider = await app.as('demo-kertu');
    let response = await nurse('/specialties', 'POST', { patientId: maya, encounterId: 'current', kind: 'restraint', values: {
      start: '2026-12-04T10:18:00+02:00', method: 'Physical holding', observationMinutes: 15,
      orderedById: 'demo-andres', nurseId: 'demo-jaana', reason: 'Safety concern', participants: 'Ward staff',
    } });
    assert.equal(response.status, 200, response.data.error);
    const item = latest(response.data, maya, 'restraint'), path = `/specialties/${item.id}`;
    const time = '2026-12-04T10:28:00+02:00', note = ' Discussed the event with the patient & staff.\nAgreed on next steps. ';
    const save = (user, version, fields = {}) => user(`${path}/debrief`, 'POST', { expectedVersion: version, time, note, ...fields });
    assert.equal((await save(nurse, item.version)).status, 409);
    response = await nurse(`${path}/status`, 'POST', { expectedVersion: item.version, to: 'Ended', at: '2026-12-04T10:24:00+02:00', reason: 'Calm' });
    assert.equal(response.status, 200, response.data.error);
    const ended = latest(response.data, maya, 'restraint');
    assert.equal((await save(assistant, ended.version)).status, 403);
    assert.equal((await save(outsider, ended.version)).status, 403);
    assert.equal((await save(nurse, item.version)).status, 409);
    for (const fields of [{ time: '2026-12-04T10:23:00+02:00' }, { time: '2026-12-04T10:31:00+02:00' }, { time: 'invalid' }, { note: ' ' }]) {
      assert.equal((await save(nurse, ended.version, fields)).status, 400);
    }
    response = await save(nurse, ended.version);
    assert.equal(response.status, 200, response.data.error);
    const updated = latest(response.data, maya, 'restraint');
    const { restraintDebrief, version, updatedAt, ...original } = updated;
    assert.deepEqual(original, Object.fromEntries(Object.entries(ended).filter(([key]) => !['version', 'updatedAt'].includes(key))));
    assert.equal(version, ended.version + 1);
    const { at, ...discussion } = restraintDebrief;
    assert.deepEqual(discussion, { time: new Date(time).toISOString(), note, by: updated.author, byId: 'demo-jaana' });
    assert.ok(Date.parse(at) >= Date.parse(discussion.time) && Date.parse(at) <= Date.parse(updatedAt));
    assert.equal((await save(nurse, updated.version)).status, 409);
    const audit = (await nurse(`/patients/${maya}/history`)).data.history.find(entry => entry.entityId === item.id && entry.action === 'specialty.debrief');
    assert.deepEqual(audit.after.restraintDebrief, restraintDebrief);
    assert.match(specialtyBody(updated, value => value), /Discussed the event with the patient &amp; staff\.<br>Agreed on next steps\./);
  } finally { await app.close(); }
});

test('API: a safety plan records risk areas and level, and a review with a next review date re-arms the review task', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    const values = { time: ago(1), risks: ['Suicide', 'Self-harm'], riskLevel: 'High', concerns: 'Persistent intent', warningSigns: 'Drinking alone at night', coping: 'A walk', support: 'Mother', contact: 'Ward, 112', meansSafety: '', responsibleId: 'demo-andres', reviewAt: '2026-12-05T09:00:00+02:00' };
    assert.equal((await doctor('/specialties', 'POST', { patientId: leo, encounterId: 'current', kind: 'safetyPlan', values: { ...values, risks: ['Invented'] } })).status, 400);
    let response = await doctor('/specialties', 'POST', { patientId: leo, encounterId: 'current', kind: 'safetyPlan', values });
    assert.equal(response.status, 200, response.data.error);
    const plan = latest(response.data, leo, 'safetyPlan');
    assert.deepEqual([plan.values.risks, plan.values.riskLevel], [['Suicide', 'Self-harm'], 'High']);
    response = await doctor(`/specialties/${plan.id}/entry`, 'POST', { expectedVersion: plan.version, entry: { time: ago(0.5), riskLevel: 'High', assessment: 'Still hopeless', nextReview: '2026-12-06T09:00:00+02:00' } });
    assert.equal(response.status, 200, response.data.error);
    const reviews = response.data.tasks.filter(task => task.patientId === leo && task.label === 'Review safety plan' && task.assignedTo === 'demo-andres');
    assert.deepEqual(reviews.map(task => Date.parse(task.dueAt)).toSorted(), [Date.parse(values.reviewAt), Date.parse('2026-12-06T09:00:00+02:00')]);
  } finally { await app.close(); }
});

test('the next observation check after a save defaults to one interval later, capped at now', () => {
  const item = { values: { observationMinutes: 15 } }, now = '2026-03-12T01:00:00.000Z';
  assert.equal(nextCheckTime(item, '2026-03-11T22:15:00.000Z', now), '2026-03-11T22:30:00.000Z', 'Catching up missed checks');
  assert.equal(nextCheckTime(item, '2026-03-12T00:50:00.000Z', now), now, 'Never in the future');
  assert.equal(nextCheckTime({ values: {} }, '2026-03-11T22:15:00.000Z', now), now, 'Without an interval the check is now');
});
