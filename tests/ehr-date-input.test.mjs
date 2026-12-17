import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDateInput, parseDateTimeInput, formatDateTimeInput, parseTimeInput, inputValue } from '../ehr/date-input.js';

test('hour and minute shortcuts keep one or two digits for the hour and exactly two for minutes', () => {
  for (let hour = 0; hour < 24; hour++) {
    const hh = String(hour).padStart(2, '0');
    for (const prefix of [String(hour), hh]) {
      assert.equal(parseTimeInput(prefix), hh + ':00');
      assert.equal(parseTimeInput(prefix + '05'), hh + ':05');
      assert.equal(parseTimeInput(prefix + '59'), hh + ':59');
    }
  }
  assert.equal(parseTimeInput(' 947 '), '09:47');
  assert.equal(inputValue({ value: '9', matches: selector => selector.includes('data-clock-time') }), '09:00');
  for (const value of ['24', '99', '960', '9:', '9:5', '12.', '12.3', '2400', '1260', '12345']) assert.equal(parseTimeInput(value), null, value);
});

test('compact dates are day first and require a full valid year', () => {
  assert.equal(parseDateInput('29022024'), '2024-02-29');
  assert.equal(parseDateTimeInput('04122026 9'), '2026-12-04T09:00');
  assert.equal(formatDateTimeInput('04122026 12', 'et'), '04.12.2026 12:00');
  assert.equal(formatDateTimeInput('04122026 930', 'en'), '04/12/2026 09:30');
  for (const text of ['041226 9', '29022025 12', '04122026 24', '04122026 960', '04122026']) assert.equal(parseDateTimeInput(text), null, text);
});

test('time-only fields use a 24-hour clock and retain invalid input for correction', () => {
  assert.equal(parseTimeInput('14:00'), '14:00');
  assert.equal(parseTimeInput(' 8.05 '), '08:05');
  assert.equal(parseTimeInput('00:00'), '00:00');
  assert.equal(parseTimeInput('23:59'), '23:59');
  assert.equal(parseTimeInput('0000'), '00:00');
  assert.equal(parseTimeInput('0947'), '09:47');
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
    assert.equal(formatDateTimeInput(text.replace('09:05', '0905'), language), text);
  }
  assert.equal(parseDateTimeInput('7.12.2026 9:05'), '2026-12-07T09:05');
  assert.equal(parseDateTimeInput('07-12-2026 09.05'), '2026-12-07T09:05');
  assert.equal(parseDateTimeInput('29.02.2024 00:00'), '2024-02-29T00:00');
  assert.equal(parseDateTimeInput('  '), '');
  assert.equal(parseDateTimeInput('07.12.2026 2400'), null);
  assert.equal(formatDateTimeInput(''), '');
  for (const text of ['31.02.2026 09:05', '07.12.2026 24:00', '07.12.2026 12:60', '2026-02-31T12:30', '12/31/2026 09:05', '2026-12-07', 'no date']) {
    assert.equal(parseDateTimeInput(text), null, text);
    assert.equal(formatDateTimeInput(text), text, 'An invalid typed value remains available for correction');
  }
});
