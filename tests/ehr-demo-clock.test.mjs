import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { demoNow, setDemoNow, setDemoClock, tickDemoClock, getDemoNow, setDemoNowProvider, today, tomorrowMorning, tallinnTimeToISO, patientRecords, draftOrder, addDays } from '../ehr/model.js';
import { activeOn } from '../ehr/admin.js';
import { minutesSince } from '../ehr/emergency.js';
import { seedSlots } from '../ehr/orders.js';
import { draftEPrescription } from '../ehr/medication-chart.js';
import { parseBarcode } from '../ehr/or-icu.js';

const initial = demoNow;
test.afterEach(() => { setDemoNowProvider(null); setDemoNow(initial); });

test('fixed clocks keep their supplied instant and Tallinn calendar day', () => {
  setDemoClock({ mode: 'fixed', now: '2026-12-06T22:30:00Z' }, () => { throw new Error('Fixed clocks have no elapsed timer.'); });
  assert.equal(getDemoNow(), '2026-12-06T22:30:00Z');
  assert.equal(tickDemoClock(), '2026-12-06T22:30:00Z');
  assert.equal(today(), '2026-12-07');
  setDemoNow('2026-12-08T10:30:00+02:00');
  assert.equal(getDemoNow(), '2026-12-08T10:30:00+02:00', 'The deterministic test override preserves offset text.');
});

test('live clocks advance one to one on every read and catch up after a long pause', () => {
  let elapsed = 1200;
  setDemoClock({ mode: 'live', now: '2026-12-06T21:59:30Z' }, () => elapsed);
  assert.equal(getDemoNow(), '2026-12-06T21:59:30.000Z');
  assert.equal(getDemoNow(), '2026-12-06T21:59:30.000Z', 'Reads do not add time themselves.');
  elapsed += 90000;
  assert.equal(getDemoNow(), '2026-12-06T22:01:00.000Z');
  assert.equal(today(), '2026-12-07');
  elapsed += 2 * 86400000;
  assert.equal(tickDemoClock(), '2026-12-08T22:01:00.000Z', 'Suspended tabs catch up without counting timer ticks.');
  assert.equal(today(), '2026-12-09');
});

test('authoritative clock changes may move backwards and a fixed override stops live elapsed time', () => {
  let elapsed = 0;
  setDemoClock({ mode: 'live', now: '2026-12-08T10:00:00Z' }, () => elapsed);
  elapsed = 3600000;
  assert.equal(getDemoNow(), '2026-12-08T11:00:00.000Z');
  setDemoClock({ mode: 'live', now: '2026-12-05T08:00:00Z' }, () => elapsed);
  elapsed += 60000;
  assert.equal(getDemoNow(), '2026-12-05T08:01:00.000Z');
  setDemoNow('2026-12-04T10:30:00+02:00');
  elapsed += 86400000;
  assert.equal(getDemoNow(), '2026-12-04T10:30:00+02:00');
});

test('request providers isolate concurrent clinical reads across awaits and fall back outside requests', async () => {
  const scope = new AsyncLocalStorage();
  let elapsed = 0;
  setDemoClock({ mode: 'live', now: '2026-12-04T08:30:00Z' }, () => elapsed);
  setDemoNowProvider(() => scope.getStore());
  const probe = now => scope.run(now, async () => {
    assert.equal(getDemoNow(), now);
    const first = today();
    await Promise.resolve();
    assert.equal(today(), first);
    assert.equal(getDemoNow(), now, 'A request snapshot stays stable across awaits.');
    return { day: today(), active: activeOn({ validFrom: '2027-01-01' }), minutes: minutesSince('2026-12-31T22:00:00Z') };
  });
  const [before, after] = await Promise.all([probe('2026-12-31T21:30:00Z'), probe('2026-12-31T22:30:00Z')]);
  assert.deepEqual(before, { day: '2026-12-31', active: false, minutes: 0 });
  assert.deepEqual(after, { day: '2027-01-01', active: true, minutes: 30 });
  elapsed += 60000;
  assert.equal(getDemoNow(), '2026-12-04T08:31:00.000Z');
});

test('live elapsed time and tomorrow collection keep Tallinn daylight saving boundaries', () => {
  let elapsed = 0;
  setDemoClock({ mode: 'live', now: '2027-03-27T23:30:00Z' }, () => elapsed);
  assert.equal(today(), '2027-03-28');
  assert.equal(tomorrowMorning(), '2027-03-29T03:00:00.000Z');
  elapsed += 2 * 3600000;
  assert.equal(getDemoNow(), '2027-03-28T01:30:00.000Z');
  assert.equal(today(), '2027-03-28');
  setDemoClock({ mode: 'fixed', now: '2027-10-30T21:30:00Z' });
  assert.equal(today(), '2027-10-31');
  assert.equal(tomorrowMorning(), '2027-11-01T04:00:00.000Z');
  assert.throws(() => tallinnTimeToISO('2027-03-28T03:30'), /does not exist in Tallinn/);
  assert.throws(() => tallinnTimeToISO('2027-10-31T03:30'), /occurs twice in Tallinn/);
});

test('clock changes do not regenerate seed openings or historical encounter facts', () => {
  const openings = structuredClone(seedSlots), encounterEnd = patientRecords[0].encounters[0].end;
  setDemoClock({ mode: 'fixed', now: '2030-01-01T00:00:00Z' });
  assert.deepEqual(seedSlots, openings);
  assert.equal(patientRecords[0].encounters[0].end, encounterEnd);
});

test('runtime clinical dates use the Tallinn day and year rather than the UTC date', () => {
  const record = patientRecords[0];
  const prescription = draftEPrescription({ drugId: 'amlodipine', name: 'Amlodipine', dose: '5 mg', route: 'Oral', frequency: 'Once daily', status: 'Active' }, record, { name: 'Demo doctor' }, 'test-clock-rx', '2026-12-31T22:30:00Z');
  assert.equal(prescription.prescribedAt, '2027-01-01');
  assert.equal(prescription.validUntil, '2027-06-30');
  setDemoNow('2049-12-31T22:30:00Z');
  assert.equal(parseBarcode('(01)04012345000031(17)991231').expiry, '2099-12-31', 'Century inference follows Tallinn New Year.');
});

test('invalid clock snapshots do not replace the active fixed clock', () => {
  setDemoNow(initial);
  for (const snapshot of [{ mode: 'fast', now: initial }, { mode: 'live', now: 'not a date' }, { mode: 'fixed', now: '2026-12-07T10:00' }]) assert.throws(() => setDemoClock(snapshot), /valid demo clock/);
  assert.equal(getDemoNow(), initial);
});

test('tomorrow\'s blood collection is planned for the 06:00 round on the Tallinn calendar', () => {
  assert.equal(draftOrder({ panelId: 'renal', timing: 'tomorrow', priority: 'routine' }, 'DEMO-2048').scheduledAt, tallinnTimeToISO(`${addDays(today(), 1)}T06:00`));
  setDemoNow('2027-03-27T23:00:00+02:00');
  assert.equal(draftOrder({ panelId: 'fbc', timing: 'tomorrow', priority: 'routine' }).scheduledAt, '2027-03-28T03:00:00.000Z', 'across the spring clock change');
});
