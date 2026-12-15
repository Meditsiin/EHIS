import test from 'node:test';
import assert from 'node:assert/strict';
import { flowsheetColumns, flowsheetWindow, flowsheetOffset, flowsheetTrend, rowPoints, medicationRows } from '../ehr/nursing.js';
import { flowsheetPanel } from '../ehr/flowsheet-view.js';
import { doseSchedule, getDemoNow, patientRecords, setDemoNow, updateDose } from '../ehr/model.js';

const at = time => `2026-12-04T${time}:00+02:00`;
const iso = time => new Date(time).toISOString();

test('Tallinn midnight never creates administrations in the chart or flowsheet', t => {
  const previous = getDemoNow();
  t.after(() => setDemoNow(previous));
  const from = '2026-12-14T00:00:00+02:00', to = '2026-12-15T00:00:00+02:00';
  const record = structuredClone(patientRecords.find(row => row.patient.id === 'DEMO-2048'));
  const slot = 'med-amlodipine@2026-12-14T08:00';
  const check = expected => {
    const doses = doseSchedule(record, '2026-12-14', 1).flatMap(row => row.doses);
    const marks = medicationRows({ record }, from, to).flatMap(row => row.marks);
    assert.equal(doses.find(d => d.id === slot).status, expected);
    assert.equal(marks.find(m => m.doseId === slot).status, expected);
    assert.equal(marks.find(m => m.medicationId === 'med-omeprazole').status, 'Not recorded');
    assert.equal(marks.find(m => m.medicationId === 'med-enoxaparin').status, 'Not recorded');
  };
  setDemoNow('2026-12-14T23:59:59+02:00');
  check('Not recorded');
  setDemoNow(to);
  check('Not recorded');
  const entry = updateDose(record, { medicationId: 'med-amlodipine', doseId: slot, action: 'given',
    time: '2026-12-14T08:05:00+02:00', reason: 'Late entry for the morning round' });
  record.doseRecords.push(entry);
  check('Given');
  setDemoNow('2026-12-22T09:00:00+02:00');
  check('Given');
});

test('ICU flowsheet preserves hourly observations and every five-minute reading in an acute burst', () => {
  const times = ['00:00', '02:00', '04:00', '06:00', '08:00', '08:05', '08:10', '08:15', '08:20', '09:00', '10:00'];
  const record = { patient: { id: 'ICU-1' }, vitals: times.map((time, index) => ({ time: at(time), values: { heartRate: 80 + index, systolic: 120 - index, diastolic: 70 }, status: 'Recorded' })) };
  const pulse = rowPoints('heartRate', { record }, at('00:00'), at('11:00'));
  const pressure = rowPoints('bp', { record }, at('00:00'), at('11:00'));
  const columns = flowsheetColumns([...pulse, ...pressure], at('00:00'), at('11:00'));
  assert.deepEqual(columns, times.map(time => iso(at(time))));
  for (const column of columns) {
    assert.equal(pulse.filter(point => Date.parse(point.time) === Date.parse(column)).length, 1);
    assert.equal(pressure.filter(point => Date.parse(point.time) === Date.parse(column)).length, 1);
  }
});

test('flowsheet columns share equivalent instants, sort independently of source order and exclude the next window', () => {
  const points = [at('09:05'), at('08:00'), '2026-12-04T07:05:00Z', at('09:00'), at('10:00'), at('07:59'), 'not a time'].map(time => ({ time }));
  const original = points.map(point => point.time);
  assert.deepEqual(flowsheetColumns(points, at('08:00'), at('10:00')), [at('08:00'), at('09:00'), at('09:05')].map(iso));
  assert.deepEqual(points.map(point => point.time), original, 'Building columns never mutates the source');
  assert.deepEqual(flowsheetColumns(points, at('08:00'), at('08:00')), []);
  assert.deepEqual(flowsheetColumns([], at('08:00'), at('10:00')), []);
});

test('equal-time nursing observations retain distinct IDs and sources while OR samples stay read-only', () => {
  const values = { heartRate: 80, systolic: 120, diastolic: 70, respiratoryRate: 16, spo2: 98, temperature: 36.5, oxygen: false, consciousness: 'A' };
  const record = { patient: { id: 'ICU-1' }, vitals: [
    { id: 'OBS-A', time: at('09:05'), values, status: 'Recorded' },
    { id: 'OBS-B', time: at('09:05'), values: { ...values, heartRate: 90 }, source: 'Bedside monitor', status: 'Recorded' },
    { id: 'OBS-VOID', time: at('09:05'), values, status: 'Entered in error' },
  ] };
  const operations = [{ patientId: 'ICU-1', anaesthesia: { samples: [{ time: at('09:05'), phase: 'recovery', values: { hr: 85, sbp: 115, dbp: 65 } }] } }];
  for (const row of ['heartRate', 'bp', 'news2']) {
    const points = rowPoints(row, { record, operations }, at('09:00'), at('10:00'));
    assert.deepEqual(points.filter(point => point.vitalsId).map(point => [point.vitalsId, point.source]), [['OBS-A', 'Nursing observation round'], ['OBS-B', 'Bedside monitor']]);
    assert.deepEqual(flowsheetColumns(points, at('09:00'), at('10:00')), [iso(at('09:05'))]);
    if (row !== 'news2') {
      assert.equal(points.length, 3);
      assert.equal(points.at(-1).vitalsId, undefined);
      assert.equal(points.at(-1).source, 'Recovery room');
    }
  }
});

test('repeated Tallinn clock hours on the autumn DST change retain separate exact columns', () => {
  const first = '2026-10-25T03:05:00+03:00', second = '2026-10-25T03:05:00+02:00';
  assert.deepEqual(flowsheetColumns([{ time: second }, { time: first }], '2026-10-25T00:00:00Z', '2026-10-25T02:00:00Z'), [iso(first), iso(second)]);
});

test('rolling periods end at the clock, with no gaps or duplicate readings when paging', () => {
  const oneHour = flowsheetWindow('1h', 0, at('10:30'));
  assert.equal(oneHour.columns.length, 12);
  assert.equal(Date.parse(oneHour.columns[1]) - Date.parse(oneHour.columns[0]), 5 * 60000);
  assert.equal(Date.parse(oneHour.to) - Date.parse(oneHour.from), 3600000);
  assert.equal(oneHour.from, iso(at('09:30')));
  assert.equal(oneHour.to, iso(at('10:30')));
  assert.equal(flowsheetWindow('1h', -1, at('10:30')).exclusive, oneHour.from);
  assert.deepEqual(flowsheetColumns([{ time: at('10:30') }], oneHour.from, oneHour.exclusive), [oneHour.to]);
  const sixHours = flowsheetWindow('6h', -1, at('10:30'));
  assert.equal(sixHours.columns.length, 12);
  assert.equal(Date.parse(sixHours.columns[1]) - Date.parse(sixHours.columns[0]), 30 * 60000);
  assert.equal(Date.parse(sixHours.to) - Date.parse(sixHours.from), 6 * 3600000);
  assert.equal(flowsheetWindow('24h', -1, at('10:30')).to, iso('2026-12-03T10:30:00+02:00'));
});

test('zoom centers an exact historical instant and cannot advance past the chart clock', () => {
  const until = at('10:30'), anchor = at('06:15');
  for (const range of ['1h', '6h']) {
    const span = flowsheetWindow(range, flowsheetOffset(range, anchor, until), until);
    assert.equal((Date.parse(span.from) + Date.parse(span.to)) / 2, Date.parse(anchor));
  }
  assert.equal(flowsheetOffset('24h', anchor, until), 0);
  assert.equal(flowsheetOffset('1h', at('11:00'), until), 0);
  assert.equal(flowsheetOffset('encounter', anchor, until), 0);
  assert.equal(flowsheetOffset('1h', null, until), 0);
});

test('a sample taken but not yet resulted marks its laboratory rows as pending at the collection time', () => {
  const record = { patient: { id: 'ICU-1' }, observations: [{ testId: 'crp', value: 40, time: at('06:00') }] };
  const samples = [{ time: at('09:10'), status: 'Collected', testIds: ['crp', 'lactate'] }, { time: at('12:00'), status: 'In progress', testIds: ['crp'] }];
  assert.deepEqual(rowPoints('lab:crp', { record, samples }, at('00:00'), at('11:00')), [{ time: at('06:00'), value: 40 }, { time: at('09:10'), pending: 'Collected' }]);
  assert.deepEqual(rowPoints('lab:lactate', { record, samples }, at('00:00'), at('11:00')), [{ time: at('09:10'), pending: 'Collected' }]);
  assert.deepEqual(rowPoints('lab:hb', { record, samples }, at('00:00'), at('11:00')), []);
  assert.deepEqual(flowsheetColumns(rowPoints('lab:lactate', { record, samples }, at('00:00'), at('11:00')), at('00:00'), at('11:00')), [iso(at('09:10'))], 'The collection time has its own column');
  assert.deepEqual(rowPoints('lab:crp', { record }, at('00:00'), at('11:00')), [{ time: at('06:00'), value: 40 }]);
});

test('a rolling period keeps fluid totals on clock hours and clips both partial hours', () => {
  const record = { patient: { id: 'P' }, medications: [] };
  const entries = ['08:29', '09:00', '09:45', '10:29', '10:30'].map(time =>
    ({ kind: 'fluid', patientId: 'P', direction: 'in', route: 'Oral', time: at(time), volume: 20 }));
  const points = rowPoints('intake', { record, entries }, at('08:30'), at('10:30'));
  assert.deepEqual(points.map(p => [p.time, p.value]), [[iso(at('09:00')), 40], [iso(at('10:00')), 20]]);
  assert.deepEqual(points.map(p => [p.until, p.partial]), [[iso(at('10:00')), false], [iso(at('10:30')), true]]);
});

const renderRow = (item, { labById, signs = [], now = at('10:30'), cursor } = {}) => flowsheetPanel({
  app: { state: { labById }, stamp: String, date: String, time: time => time.slice(11, 16) },
  span: flowsheetWindow('1h', 0, now), view: { mode: 'graph', range: '1h', offset: 0, cursor },
  now, signs, data: [item], latestText: '', actions: '',
});

test('trend lines use the closest valid reading on either side without adding readings to the visible window', () => {
  const vitals = [
    ['08:00', 60], ['09:00', 70], ['09:15', 180, 'Entered in error'], ['10:00', 80],
    ['10:45', 95], ['11:00', 100],
  ].map(([time, heartRate, status = 'Recorded']) => ({ id: time, time: at(time), status, values: { heartRate } }));
  const source = { record: { patient: { id: 'ICU-1' }, vitals } };
  const span = flowsheetWindow('1h', -1, at('11:30'));
  const series = flowsheetTrend('heartRate', source, span, Date.parse(at('07:00')), at('11:30'));
  assert.deepEqual(series.points.map(p => p.value), [80]);
  assert.equal(series.neighbours.value.before.value, 70);
  assert.equal(series.neighbours.value.after.value, 95);
  for (const reversed of [true, false]) {
    const html = flowsheetPanel({ app: { state: {}, stamp: String, date: String, time: String },
      span, view: { mode: 'graph', range: '1h', offset: -1 }, now: at('11:30'), reversed,
      signs: [], actions: '', data: [{ row: { id: 'heartRate', label: 'Heart rate' }, ...series }] });
    const line = html.match(/<polyline class="fs-value"[^>]*points="([^"]+)"/)[1];
    assert.deepEqual(line.split(' ').map(pair => Number(pair.split(',')[0])), reversed ? [150, 50, -25] : [-50, 50, 125]);
    assert.equal(html.match(/<circle /g).length, 1);
    assert.equal(html.match(/class="fs-readout/g).length, 1);
    assert.ok([...html.matchAll(/data-nu-track="([^"]+)"/g)].every(match => match[1] === String(Date.parse(at('10:00')))));
    assert.match(html, /data-vitals-id="10:00"/);
  }
  const bounded = flowsheetTrend('heartRate', source, span, Date.parse(at('09:20')), at('10:30'));
  assert.equal(bounded.neighbours.value.before, undefined);
  assert.equal(bounded.neighbours.value.after, undefined);
  const empty = flowsheetTrend('heartRate', source, flowsheetWindow('1h', 0, at('12:30')), Date.parse(at('07:00')), at('12:30'));
  assert.deepEqual(empty, { points: [], neighbours: {} });
});

test('pressure components independently find adjacent readings even when the lower value is missing', () => {
  const vitals = [['08:00', 110, 70], ['09:00', 120], ['10:00', 122, 76], ['10:30', 123], ['10:55', 126, 80]]
    .map(([time, systolic, diastolic]) => ({ time: at(time), status: 'Recorded', values: { systolic, diastolic } }));
  const source = { record: { patient: { id: 'ICU-1' }, vitals } };
  const span = flowsheetWindow('1h', -1, at('11:30'));
  const { neighbours } = flowsheetTrend('bp', source, span, Date.parse(at('07:00')), at('11:30'));
  assert.equal(neighbours.value.before.value, 120);
  assert.equal(neighbours.low.before.low, 70);
  assert.equal(neighbours.value.after.value, 123, 'A reading exactly at the exclusive end connects to the edge');
  assert.equal(neighbours.low.after.low, 80);
});

test('stable traces keep changes, selected readings, exceptions and occasional reference labels', () => {
  const points = [80, 80, 80, 80, 80, 80, 81, 81, 110, 110, 80].map((value, i) => ({
    value, time: new Date(Date.parse(at('09:30')) + i * 300000).toISOString(),
  }));
  const html = renderRow({ row: { id: 'heartRate', label: 'Heart rate' }, points },
    { signs: [{ id: 'heartRate', normal: [51, 90] }], cursor: points[7].time });
  assert.equal(html.match(/<circle /g).length, points.length);
  assert.equal(html.match(/class="fs-readout">80<\/text>/g).length, 3);
  assert.match(html, /class="fs-readout">81<\/text>/);
  assert.match(html, /class="fs-readout selected">81<\/text>/);
  assert.equal(html.match(/class="fs-readout flagged">110 ↑<\/text>/g).length, 2);
});

test('overview keeps simultaneous entries together in one lane and switches between the latest and selected values', () => {
  const item = { row: { id: 'heartRate', label: 'Heart rate' }, points: [
    { time: at('09:55'), value: 81, vitalsId: 'earlier' },
    { time: at('09:55'), value: 82, vitalsId: 'repeat' },
    { time: at('10:20'), value: 85, vitalsId: 'latest' },
  ] };
  const initial = renderRow(item);
  assert.doesNotMatch(initial, /<table|Exact times|fs-cursor/);
  assert.match(initial, /data-vitals-id="latest"/);
  const selected = renderRow(item, { cursor: iso(at('09:55')) });
  assert.equal(selected.match(/data-nu-row="heartRate"/g).length, 1);
  assert.match(selected, /data-vitals-id="earlier"/);
  assert.match(selected, /data-vitals-id="repeat"/);
  assert.doesNotMatch(selected, /data-vitals-id="latest"|<table/);
});

test('one selected time shows both outstanding doses and leaves other times empty', () => {
  const data = ['Enoxaparin', 'Omeprazole', 'Amlodipine'].map((name, i) => ({
    row: { id: 'medications' }, med: { id: name, name, medication: { route: i ? 'Oral' : 'Subcutaneous' }, segments: [],
      marks: [{ time: at(i ? '08:00' : '07:00'), status: 'Not recorded', dose: i === 2 ? '5 mg' : '20 mg', doseId: name, medicationId: name }] },
  }));
  const now = at('10:30');
  const html = flowsheetPanel({ app: { state: {}, stamp: String, date: String, time: String }, now,
    span: flowsheetWindow('24h', 0, now), view: { mode: 'graph', range: '24h', offset: 0, cursor: iso(at('08:00')) },
    signs: [], data, latestText: '', actions: '' });
  assert.equal(html.match(/data-nu-row="medications"/g).length, 3);
  assert.equal(html.match(/dose-chip missed/g).length, 2);
  assert.match(html, /data-dose="Amlodipine".*?>5 mg<span>Not recorded/);
  assert.match(html, /data-dose="Omeprazole".*?>20 mg<span>Not recorded/);
  assert.doesNotMatch(html, /<table|data-dose="Enoxaparin"/);
});

test('a diastolic-only exception flags the lower trace and the combined reading', () => {
  const html = renderRow({ row: { id: 'bp', label: 'Blood pressure' }, points: [{ time: at('10:10'), value: 125, low: 99, text: '125/99' }] },
    { signs: [{ id: 'systolic', normal: [100, 140] }, { id: 'diastolic', normal: [60, 90] }] });
  assert.match(html, /flowsheet-dot reading/);
  assert.match(html, /flowsheet-dot low flagged/);
  assert.match(html, /125\/99<span class="flowsheet-flag">↑/);
  assert.doesNotMatch(html, /125 ↑/);
});

test('high and low readings use directional flags, leaving exclamation marks for unrecorded doses', () => {
  const html = renderRow({ row: { id: 'heartRate', label: 'Heart rate' },
    points: [{ time: at('10:05'), value: 126 }, { time: at('10:15'), value: 45 }] },
  { signs: [{ id: 'heartRate', normal: [51, 90] }] });
  assert.match(html, />126 ↑<\/text>/);
  assert.match(html, />45 ↓<\/text>/);
  assert.doesNotMatch(html, /data-nu-step|data-nu-latest|>!<|45 !/);
});

test('stored laboratory intervals apply per result and pending samples leave the last numeric result visible', () => {
  const record = { observations: [{ time: at('09:40'), testId: 'crp', value: 40, resultId: 'A' }, { time: at('10:10'), testId: 'crp', value: 40, resultId: 'B' }] };
  const samples = [{ time: at('10:20'), status: 'Collected', testIds: ['crp'] }];
  const points = rowPoints('lab:crp', { record, samples }, at('09:30'), at('10:30'));
  const labById = new Map([['A', { references: { crp: { low: 0, high: 30 } } }], ['B', { references: { crp: { low: 0, high: 50 } } }]]);
  const html = renderRow({ row: { id: 'lab:crp', label: 'CRP' }, points }, { labById });
  assert.equal(html.match(/flowsheet-dot flagged/g)?.length, 1);
  assert.doesNotMatch(html, /nursing-band/);
  assert.ok(html.includes(`40</strong><small>${at('10:10')}</small></span><small class="fs-waiting">Result pending · ${at('10:20')}</small>`),
    'Both the latest result and the pending sample show a full timestamp on the same day');
});

test('an early administration counts once, with its source amount, even when its slot disappears', () => {
  const base = { name: 'Test medicine', route: 'IV', times: ['10:00'], frequency: 'Once daily', start: at('06:00'), status: 'Active', authorId: 'u' };
  const first = { ...base, id: 'a', frequency: 'Once', times: null, start: at('09:45'), dose: '50 mg' };
  const entry = { id: 'a@2026-12-04T09:45', action: 'given', medicationId: 'a', time: at('09:45'), endTime: at('10:05') };
  const record = { patient: { id: 'p' }, medications: [first, { ...base, id: 'b', dose: '100 mg' }], doseRecords: [entry] };
  const marks = () => medicationRows({ record }, at('09:30'), at('10:31'), at('10:30')).flatMap(m => m.marks);
  assert.deepEqual(marks().map(m => [m.doseId, m.dose, m.endTime]), [[entry.id, '50 mg', at('10:05')]]);
  Object.assign(first, { status: 'Replaced', end: at('09:45') });
  Object.assign(entry, { quantity: 12.5 });
  assert.deepEqual(marks().map(m => [m.doseId, m.dose]), [[entry.id, '12.5 mg']]);
});

test('a pump stopping exactly at the start of a window has a stop and no synthetic start', () => {
  const record = { patient: { id: 'p' }, medications: [{ id: 'm', name: 'Test fluid', dose: '500 mL', route: 'IV', frequency: 'Continuous', infusion: { unit: 'mL/h', rate: 50 }, start: at('07:00'), status: 'Active' }],
    infusionEvents: [{ medicationId: 'm', action: 'started', rate: 50, time: at('08:30') }, { medicationId: 'm', action: 'stopped', time: at('09:30') }] };
  const [med] = medicationRows({ record }, at('09:30'), at('10:30'), at('10:30'));
  const html = renderRow({ row: { id: 'medications' }, med });
  assert.match(html, />Stopped<\/button>/);
  assert.doesNotMatch(html, /flowsheet-bar|>50 mL\/h<\/button>/);
});

test('flowsheet medicines: one row per medicine with doses at the time given and an infusion segment per rate', () => {
  const now = at('10:30'), order = { route: 'Oral', frequency: 'Three times daily', times: ['08:00', '14:00', '20:00'], start: at('00:00'), status: 'Active', authorId: 'u1' };
  const record = { patient: { id: 'ICU-1' }, medications: [
    { ...order, id: 'M1', name: 'Paracetamol', drugId: 'paracetamol', dose: '500 mg', status: 'Replaced', end: at('09:00') },
    { ...order, id: 'M3', name: 'Paracetamol', drugId: 'paracetamol', dose: '1 g', frequency: 'Every 6 hours as needed', times: null, start: at('09:00') },
    { ...order, id: 'M4', name: 'Metformin', drugId: 'metformin', dose: '500 mg' },
    { id: 'M2', name: 'Noradrenaline', drugId: 'noradrenaline', route: 'Intravenous', dose: '4 mg in 50 mL', frequency: 'Continuous', infusion: { unit: 'mcg/kg/min', rate: 0.05, min: 0.01, max: 1, mcgPerMl: 80, weightKg: 70 }, start: at('06:00'), status: 'Active', authorId: 'u1' },
  ], doseRecords: [
    { id: 'M1@2026-12-04T08:00', medicationId: 'M1', action: 'given', time: at('08:20'), plannedAt: at('08:00') },
    { id: 'M3@prn@2026-12-04T09:40', medicationId: 'M3', action: 'given', prn: true, time: at('09:40'), plannedAt: null },
    { id: 'M4@2026-12-04T08:00', medicationId: 'M4', action: 'skipped', time: null, plannedAt: at('08:00'), reason: 'Nil by mouth' },
  ], infusionEvents: [['started', '06:30', 0.05], ['checked', '07:00', null], ['rate', '07:30', 0.1], ['stopped', '09:00', null], ['started', '09:30', 0.1], ['rate', '09:45', 0.2, 'Entered in error']]
    .map(([action, time, rate, status], index) => ({ id: 'I' + index, medicationId: 'M2', action, time: at(time), rate, status })) };
  const operations = [{ patientId: 'ICU-1', anaesthesia: { drugs: [{ time: at('07:10'), drug: 'Propofol', dose: 150, unit: 'mg' }, { time: at('07:40'), drug: 'Propofol', dose: 50, unit: 'mg' }, { time: at('06:10'), drug: 'Fentanyl', dose: 100, unit: 'mcg' }] } }];
  const rows = medicationRows({ record, operations }, at('07:00'), at('11:00'), now);
  const stay = medicationRows({ record, operations }, '2026-09-01T00:00:00+03:00', at('11:00'), now);
  assert.ok(stay.some(row => row.name === 'Noradrenaline'), 'An encounter over 62 days still includes infusions');
  assert.deepEqual(rows.map(row => row.name), ['Paracetamol', 'Metformin', 'Noradrenaline', 'Propofol']);
  const [paracetamol, metformin, noradrenaline, propofol] = rows;
  assert.equal(paracetamol.id, 'M3', 'A changed prescription and its as-needed doses share the row of the current order');
  assert.deepEqual(paracetamol.marks.map(mark => [iso(mark.time), mark.status, mark.dose, mark.medicationId]), [[iso(at('08:20')), 'Given', '500 mg', 'M1'], [iso(at('09:40')), 'Given', '1 g', 'M3']], 'A dose is marked when it was given, with the dose of its own order; later planned doses are not marked');
  assert.deepEqual(metformin.marks.map(mark => [iso(mark.time), mark.status]), [[iso(at('08:00')), 'Skipped']]);
  assert.deepEqual(noradrenaline.segments.map(run => [iso(run.from), iso(run.to), run.rate, Boolean(run.stopped), Boolean(run.running)]), [
    [iso(at('06:30')), iso(at('07:30')), 0.05, false, false], [iso(at('07:30')), iso(at('09:00')), 0.1, true, false], [iso(at('09:30')), iso(now), 0.1, false, true]],
  'A check keeps the segment, a rate change starts a new one, a stop ends it and an entry in error is ignored');
  assert.deepEqual(noradrenaline.marks, []);
  assert.ok(noradrenaline.volume > 0);
  assert.deepEqual(propofol.marks.map(mark => mark.dose), ['150 mg', '50 mg']);
  assert.equal(propofol.medication, undefined);

  const earlier = medicationRows({ record, operations }, at('06:00'), at('07:20'), now);
  assert.deepEqual(earlier.map(row => row.name), ['Noradrenaline', 'Fentanyl', 'Propofol'], 'Only medicines given in the window are listed');
  assert.deepEqual(earlier[0].segments.map(run => [iso(run.from), Boolean(run.running)]), [[iso(at('06:30')), false]], 'A past window shows no segment as running now');
  assert.deepEqual(medicationRows({ record: { ...record, medications: [], doseRecords: [], infusionEvents: [] } }, at('07:00'), at('11:00'), now), []);
});
test('planned medicines use effective times, exclude held and past administrations and can be the only event in a row', () => {
  const order = { id: 'm', name: 'Test tablet', route: 'Oral', dose: '5 mg', frequency: 'Three times daily', times: ['08:00', '14:00', '20:00'], start: at('00:00'), status: 'Active', authorId: 'u' };
  const record = { patient: { id: 'P' }, medications: [order], doseRecords: [{ id: 'm@2026-12-04T14:00', medicationId: 'm', action: 'rescheduled', time: at('13:00') }] };
  const rows = plannedUntil => medicationRows({ record, plannedUntil }, at('10:00'), at('10:31'), at('10:30'));
  assert.deepEqual(rows(), []);
  assert.deepEqual(rows(at('12:59')), []);
  assert.deepEqual(rows(at('14:30'))[0].marks.map(m => [m.time, m.planned, m.status]), [[at('13:00'), true, 'Rescheduled']]);
  order.status = 'Paused';
  assert.deepEqual(rows(at('14:30')), []);
});
