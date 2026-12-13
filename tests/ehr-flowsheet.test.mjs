import test from 'node:test';
import assert from 'node:assert/strict';
import { flowsheetColumns, flowsheetWindow, rowPoints } from '../ehr/nursing.js';

const at = time => `2026-12-04T${time}:00+02:00`;
const iso = time => new Date(time).toISOString();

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

test('acute observation windows offer five-minute and half-hour graph guides without changing historical windows', () => {
  const oneHour = flowsheetWindow('1h', 0, at('10:30'));
  assert.equal(oneHour.columns.length, 12);
  assert.equal(Date.parse(oneHour.columns[1]) - Date.parse(oneHour.columns[0]), 5 * 60000);
  assert.equal(Date.parse(oneHour.to) - Date.parse(oneHour.from), 3600000);
  const sixHours = flowsheetWindow('6h', -1, at('10:30'));
  assert.equal(sixHours.columns.length, 12);
  assert.equal(Date.parse(sixHours.columns[1]) - Date.parse(sixHours.columns[0]), 30 * 60000);
  assert.equal(Date.parse(sixHours.to) - Date.parse(sixHours.from), 6 * 3600000);
  assert.equal(flowsheetWindow('24h', -1, at('10:30')).to, iso('2026-12-03T11:00:00+02:00'));
});
