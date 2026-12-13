import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDateTimeInput, formatDateTimeInput, parseTimeInput, inputValue } from '../ehr/date-input.js';

test('time-only fields use a 24-hour clock and retain invalid input for correction', () => {
  assert.equal(parseTimeInput('14:00'), '14:00');
  assert.equal(parseTimeInput(' 8.05 '), '08:05');
  assert.equal(parseTimeInput('00:00'), '00:00');
  assert.equal(parseTimeInput('23:59'), '23:59');
  assert.equal(parseTimeInput(''), '');
  assert.equal(inputValue({ value: '8.05', matches: selector => selector.includes('data-clock-time') }), '08:05');
  assert.equal(inputValue({ value: '24:00', matches: selector => selector.includes('data-clock-time') }), '24:00');
  for (const value of ['24:00', '12:60', '-1:30', '2 PM', '12:30 AM', '14:00:00']) assert.equal(parseTimeInput(value), null);
});

test('date-time pickers preserve the localized day and clock without applying a browser timezone', () => {
  for (const language of ['en', 'et']) {
    const text = formatDateTimeInput('2026-12-07T09:05', language);
    assert.equal(text, language === 'et' ? '07.12.2026 09:05' : '07/12/2026 09:05');
    assert.equal(parseDateTimeInput(text), '2026-12-07T09:05');
  }
  assert.equal(parseDateTimeInput('7.12.2026 9:05'), '2026-12-07T09:05');
  assert.equal(parseDateTimeInput('07-12-2026 09.05'), '2026-12-07T09:05');
  assert.equal(parseDateTimeInput('29.02.2024 00:00'), '2024-02-29T00:00');
  assert.equal(parseDateTimeInput('  '), '');
  assert.equal(formatDateTimeInput(''), '');
  for (const text of ['31.02.2026 09:05', '07.12.2026 24:00', '07.12.2026 12:60', '2026-02-31T12:30', '12/31/2026 09:05', '2026-12-07', 'no date']) {
    assert.equal(parseDateTimeInput(text), null, text);
    assert.equal(formatDateTimeInput(text), text, 'An invalid typed value remains available for correction');
  }
});
