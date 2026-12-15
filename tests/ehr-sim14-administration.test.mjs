// SIM14 F3: medicines given before they were charted (theatre, emergency), late infusion entries, a doctor's pump stop, batch
// numbers, a dose documented for another nurse, changed long intervals and order-change notices.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoNow, draftPrescription, patientRecords, updateInfusion, unrecordedDoses, tallinnDate } from '../ehr/model.js';
import { prescriptionNotices } from '../ehr/patient-case.js';
import { translate } from '../ehr/i18n.js';

const maya = 'DEMO-2048';
const base = patientRecords.find(record => record.patient.id === maya);
const record = (medications = [], more = {}) => ({ ...base, patient: { ...base.patient, allergies: [], allergyDetails: [] }, medications, doseRecords: [], infusionEvents: [], ...more });
const hours = value => new Date(Date.parse(demoNow) + value * 3600000).toISOString();

test('a one-time dose or infusion already given is ordered at its real time, within 24 hours of this stay', () => {
  const txa = { drugId: 'tranexamic-acid', route: 'IV', dose: '1 g', frequency: 'Once' };
  assert.equal(draftPrescription({ ...txa, startAt: hours(-6) }, record()).startAt, hours(-6));
  assert.throws(() => draftPrescription({ ...txa, startAt: hours(-30) }, record()), /up to 24 hours back/);
  const oxytocin = { drugId: 'oxytocin', route: 'IV infusion', dose: '40 IU in 500 mL', frequency: 'Single administration', infusion: { rate: 125, additives: [] } };
  assert.equal(draftPrescription({ ...oxytocin, startAt: hours(-3) }, record()).startAt, hours(-3));
  // Before the admission of the current stay, and for regular doses, the start stays in the present.
  assert.throws(() => draftPrescription({ ...txa, startAt: hours(-6) }, { ...record(), patient: { ...record().patient, location: { setting: 'Inpatient' }, admission: hours(-2) } }), /up to 24 hours back/);
  assert.throws(() => draftPrescription({ drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours', startAt: hours(-3) }, record()), /cannot start in the past/);
  assert.equal(translate('et', 'A dose or infusion already given is ordered at its time, up to 24 hours back within this stay.').startsWith('Juba manustatud'), true);
});

test('an infusion entry older than 12 hours is a late entry with a reason, kept at its real time', () => {
  const glucose = { id: 'RX-G', ...draftPrescription({ drugId: 'glucose', route: 'IV', dose: '1,000 mL', frequency: 'Continuous', infusion: { rate: 80, additives: [] } }, record()), start: hours(-48), status: 'Active' };
  const chart = record([glucose]);
  assert.throws(() => updateInfusion(chart, { medicationId: 'RX-G', action: 'started', time: hours(-30) }), /late entry: write the reason/);
  const started = updateInfusion(chart, { medicationId: 'RX-G', action: 'started', time: hours(-30), reason: 'Started in theatre, charted late' });
  assert.deepEqual([started.time, started.lateEntry], [hours(-30), true]);
  assert.throws(() => updateInfusion(chart, { medicationId: 'RX-G', action: 'started', time: hours(-200), reason: 'Too old' }), /up to 7 days/);
  assert.equal(updateInfusion(chart, { medicationId: 'RX-G', action: 'started', time: hours(-1) }).lateEntry, undefined);
});

test('a changed or stopped order no longer counts its open doses; a changed 48-hour interval counts from the last dose', () => {
  const gentamicin = { id: 'RX-OLD', ...draftPrescription({ drugId: 'gentamicin', route: 'IV', dose: '10 mg', frequency: 'Every 36 hours' }, record()), start: hours(-40), status: 'Active' };
  const given = { id: 'RX-OLD@given', medicationId: 'RX-OLD', action: 'given', time: hours(-40) };
  const draft = draftPrescription({ drugId: 'gentamicin', route: 'IV', dose: '10 mg', frequency: 'Every 48 hours' }, record([gentamicin], { doseRecords: [given] }), { replacing: gentamicin });
  assert.equal(draft.startAt, hours(8), 'the next dose is 48 hours after the last one, not now');
  const missed = { id: 'RX-X', drugId: 'paracetamol', name: 'Paracetamol', dose: '1 g', route: 'Oral', frequency: 'Every 6 hours', times: ['00:00', '06:00', '12:00', '18:00'], start: hours(-20), authorId: 'demo-andres' };
  assert.ok(unrecordedDoses(record([{ ...missed, status: 'Active' }])).length > 0);
  for (const status of ['Replaced', 'Stopped']) assert.equal(unrecordedDoses(record([{ ...missed, status, end: hours(-1) }])).length, 0, status);
});

test('a patient’s prescription changes can be marked seen for that patient only', () => {
  const event = (patientId, time) => ({ id: `E-${patientId}`, type: 'medication', time, label: 'Changed: Glucose', medicationId: 'RX' });
  const records = [maya, 'DEMO-2051'].map(id => ({ patient: { id, name: id }, events: [event(id, hours(-1))] }));
  const context = { teams: [], assignments: [maya, 'DEMO-2051'].map(patientId => ({ patientId, staffIds: ['demo-jaana'], teamIds: [] })) };
  const user = { id: 'demo-jaana' };
  const ids = seen => prescriptionNotices(records, user, context, null, demoNow, seen).map(item => item.patient?.id || item.patientName);
  assert.deepEqual(ids({}), [maya, 'DEMO-2051']);
  assert.deepEqual(ids({ [maya]: demoNow }), ['DEMO-2051']);
});

test('API: retrospective dose, doctor’s pump stop, batch number, a second check for a colleague’s dose, per-patient notices', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const chartOf = data => data.records.find(item => item.patient.id === maya);
    const prescribe = async body => { const response = await doctor('/medications', 'POST', { patientId: maya, ...body }); assert.equal(response.status, 200, response.data.error); return { entity: chartOf(response.data).medications.filter(item => item.drugId === body.drugId).at(-1) }; };
    const slotOf = medication => `${medication.id}@${tallinnDate(medication.start)}T${new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(medication.start))}`;
    // A tranexamic acid dose given in an emergency three hours ago is ordered then, and recorded at that time.
    const startAt = new Date(Math.floor(Date.parse(hours(-3)) / 60000) * 60000).toISOString();
    const txa = (await prescribe({ drugId: 'tranexamic-acid', route: 'IV', dose: '1 g', frequency: 'Once', startAt })).entity;
    assert.equal(txa.start, startAt);
    const slot = slotOf(txa);
    assert.equal((await nurse('/doses', 'POST', { patientId: maya, medicationId: txa.id, doseId: slot, action: 'given', time: startAt })).status, 200);
    // The doctor stops a running infusion and records that the pump was stopped too.
    const fluid = (await prescribe({ drugId: 'glucose', route: 'IV', dose: '1,000 mL', frequency: 'Continuous', infusion: { rate: 80, additives: [] } })).entity;
    assert.equal((await nurse('/infusions', 'POST', { patientId: maya, medicationId: fluid.id, action: 'started', time: demoNow })).status, 200);
    assert.equal((await doctor(`/medications/${fluid.id}/stop`, 'POST', { reason: 'Drinking well', pumpStoppedAt: 'yesterday' })).status, 400);
    assert.equal((await nurse(`/medications/${fluid.id}/stop`, 'POST', { reason: 'Drinking well', pumpStoppedAt: demoNow })).status, 403, 'only prescribers stop orders');
    const stopped = await doctor(`/medications/${fluid.id}/stop`, 'POST', { reason: 'Drinking well', pumpStoppedAt: demoNow });
    assert.equal(stopped.status, 200);
    const chart = chartOf(stopped.data);
    assert.equal(chart.infusionEvents.filter(item => item.medicationId === fluid.id).at(-1).action, 'stopped');
    assert.equal((await doctor(`/medications/${fluid.id}/stop`, 'POST', { reason: 'Again', pumpStoppedAt: demoNow })).status, 409);
    // Anti-D immunoglobulin is traced by its batch number; other medicines have none.
    const antiD = (await prescribe({ drugId: 'anti-d', route: 'Intramuscular', dose: '1500 IU', frequency: 'Once' })).entity;
    const antiSlot = slotOf(antiD);
    const give = extra => nurse('/doses', 'POST', { patientId: maya, medicationId: antiD.id, doseId: antiSlot, action: 'given', time: antiD.start, ...extra });
    assert.equal((await give({})).status, 400);
    assert.equal((await give({ batch: 'x' })).status, 400);
    const batched = await give({ batch: 'ad-2026-114' });
    assert.equal(batched.status, 200);
    assert.equal(chartOf(batched.data).doseRecords.find(item => item.id === antiSlot).batch, 'AD-2026-114');
    assert.equal((await nurse('/doses', 'POST', { patientId: maya, medicationId: txa.id, doseId: slot, action: 'planned', reason: 'Wrong slot' })).status, 200);
    assert.equal((await nurse('/doses', 'POST', { patientId: maya, medicationId: txa.id, doseId: slot, action: 'given', time: startAt, batch: 'AB12' })).status, 400, 'no batch for tranexamic acid');
    // A high-risk dose given by another nurse: the recorder may be its second checker, without a second sign-in.
    const oxytocin = (await prescribe({ drugId: 'oxytocin', route: 'IV', dose: '5 IU', frequency: 'Once' })).entity;
    const oxySlot = slotOf(oxytocin);
    const oxy = extra => nurse('/doses', 'POST', { patientId: maya, medicationId: oxytocin.id, doseId: oxySlot, action: 'given', time: oxytocin.start, secondCheckerId: 'demo-jaana', ...extra });
    assert.equal((await oxy({})).status, 409, 'not one’s own dose');
    assert.equal((await oxy({ givenById: 'demo-piret' })).status, 200);
    // Order changes are marked seen per patient; an unknown patient is refused.
    assert.equal((await nurse('/prescription-notices', 'POST', { patientId: 'DEMO-NONE' })).status, 400);
    assert.equal((await nurse('/prescription-notices', 'POST', { patientId: maya })).status, 200);
    const notices = (await nurse('/workspace')).data.patientCase.notices;
    assert.ok(notices.patients[maya]);
    assert.equal(notices.seenAt, null);
  } finally { await app.close(); }
});
