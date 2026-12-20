import test from 'node:test';
import assert from 'node:assert/strict';
import { doseSchedule, shortenedInterval } from '../ehr/model.js';

const date = '2026-12-04';
const at = time => new Date(`${date}T${time}:00+02:00`).toISOString();
const recurring = {
  encounterId: 'DEMO-STAY', drugId: 'bisoprolol', name: 'Bisoprolol',
  dose: '5 mg', route: 'Oral', frequency: 'Three times daily',
  times: ['08:00', '14:00', '20:00'], start: at('07:30')
};

test('the first round after successive changes checks the prior actual administration', () => {
  const old = { ...recurring, id: 'old', status: 'Replaced', end: at('18:00'), replacedBy: 'interim' };
  const interim = { ...recurring, id: 'interim', status: 'Replaced', start: at('18:00'), end: at('19:00'), replaces: 'old', replacedBy: 'current' };
  const current = { ...recurring, id: 'current', dose: '2.5 mg', status: 'Active', start: at('19:00'), replaces: 'interim' };
  const given = { id: `old@${date}T14:00`, medicationId: old.id, action: 'given', time: at('17:00') };
  const chart = { patient: {}, medications: [current, old, interim], doseRecords: [given] };
  const dose = doseSchedule(chart, date, 1)[0].doses[0];
  assert.deepEqual(shortenedInterval(chart, current, dose, Date.parse(at('20:00'))), { previous: given.time });
  assert.deepEqual(shortenedInterval(chart, current, dose, Date.parse(at('22:30'))),
    { next: '2026-12-05T06:00:00.000Z', given: false });
  assert.equal(shortenedInterval(chart, { ...current, replaces: null }, dose, Date.parse(at('20:00'))), null);
  old.encounterId = 'DEMO-OTHER-STAY';
  assert.equal(shortenedInterval(chart, current, dose, Date.parse(at('20:00'))), null);
});

test('a change from weekly to daily includes the preceding weekly round', () => {
  const old = {
    ...recurring, id: 'old', status: 'Replaced', frequency: 'Once weekly', times: ['08:00'],
    start: '2026-12-01T06:00:00.000Z', end: at('07:30'), replacedBy: 'current'
  };
  const current = {
    ...recurring, id: 'current', status: 'Active', frequency: 'Once daily', times: ['08:00'], replaces: 'old'
  };
  const given = { id: 'old@2026-12-01T08:00', medicationId: old.id, action: 'given', time: '2026-12-01T09:00:00.000Z' };
  const chart = { patient: {}, medications: [current, old], doseRecords: [given] };
  const dose = doseSchedule(chart, date, 1)[0].doses[0];
  assert.deepEqual(shortenedInterval(chart, current, dose, Date.parse(at('08:00'))), { previous: given.time });
});
