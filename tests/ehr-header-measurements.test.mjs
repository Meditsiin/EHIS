import test from 'node:test';
import assert from 'node:assert/strict';
import { headerMeasurements, renderHeaderMeasurements, renderHeaderVitals, renderPatientContext } from '../ehr/patient-context.js';
import { ckdEpi } from '../ehr/medication-chart.js';
import { setLanguage } from '../ehr/i18n.js';

const now = '2026-12-04T10:30:00+02:00';
const earlier = '2026-12-03T08:00:00+02:00', latest = '2026-12-04T08:00:00+02:00';
const base = () => ({ patient: { id: 'TEST', age: 58, sex: 'Female', weightKg: 72, heightCm: 165, allergies: [] }, encounters: [], vitals: [], observations: [] });
const observation = (testId, value, time = latest, extra = {}) => ({ testId, value, time, ...extra });

test('header physical measurements select the latest valid patient-wide weight and recorded height independently', () => {
  const record = base();
  record.vitals = [
    { time: earlier, values: { weight: 73 } },
    { time: latest, encounterId: 'another-encounter', by: 'Nurse', values: { weight: 74.2 } },
    { time: '2026-12-04T09:00:00+02:00', values: { heartRate: 80 } },
    { time: '2026-12-04T09:30:00+02:00', values: { weight: -1 } },
    { time: '2026-12-04T10:00:00+02:00', status: 'Entered in error', values: { weight: 99 } },
    { time: '2026-12-05T08:00:00+02:00', values: { weight: 100 } },
    { time: 'invalid', values: { weight: 101 } },
  ];
  const facts = headerMeasurements(record, { encounterId: 'different-encounter', now });
  assert.deepEqual(facts.weight, { value: 74.2, time: latest, source: 'Latest observations', by: 'Nurse' });
  assert.deepEqual(facts.height, { value: 165, time: null, source: 'Patient details' });
  record.vitals = [];
  assert.equal(headerMeasurements(record, { now }).weight.value, 72);
  assert.equal(headerMeasurements(record, { now }).weight.time, null, 'Patient detail fallback does not invent a measurement date');
  record.patient.weightKg = 0;
  record.patient.heightCm = Infinity;
  assert.equal(headerMeasurements(record, { now }).weight, null);
  assert.equal(headerMeasurements(record, { now }).height, null);
});

test('header renal function reuses the latest measured result or the existing calculation from newer valid creatinine', () => {
  const record = base();
  record.observations = [observation('egfr', 68, earlier, { source: 'Renal laboratory' }), observation('creatinine', 80, latest, { source: 'Chemistry analyser' }), observation('egfr', 5, '2026-12-05T08:00:00+02:00'), observation('creatinine', 500, '2026-12-04T09:00:00+02:00', { status: 'Entered in error' })];
  let facts = headerMeasurements(record, { now });
  assert.equal(facts.renal.egfr, ckdEpi(80, 58, 'Female'));
  assert.equal(facts.renal.calculated, true);
  assert.equal(facts.renal.creatinine, 80);
  assert.equal(facts.renal.time, latest);
  assert.equal(facts.renal.source, 'Chemistry analyser');
  record.observations.push(observation('egfr', 53, latest, { source: 'Final laboratory eGFR' }));
  facts = headerMeasurements(record, { now });
  assert.equal(facts.renal.egfr, 53, 'A measured eGFR at the same time takes precedence over calculation');
  assert.equal(facts.renal.calculated, false);
  assert.equal(facts.renal.source, 'Final laboratory eGFR');
});

test('the predialysis suggestion dates the laboratory result separately from a newer calculation', () => {
  const record = base();
  record.observations = [observation('egfr', 15, earlier), observation('creatinine', 80)];
  const html = renderHeaderMeasurements(record, { now, stamp: time => time });
  assert.ok(html.includes('eGFR 74 mL/min'));
  assert.ok(html.includes('Last laboratory eGFR 15 on ' + earlier));
  assert.doesNotMatch(html, /eGFR below 20/);
  record.observations = [observation('egfr', 15, '2026-12-05T08:00:00Z')];
  assert.doesNotMatch(renderHeaderMeasurements(record, { now }), /header-renal-hint/);
});

test('kidney and value share the exact eGFR color band while keeping every numeric value visible', () => {
  for (const [egfr, tone] of [[120, 'green'], [60, 'green'], [59.5, 'yellow'], [30, 'yellow'], [29, 'orange'], [15, 'orange'], [14, 'red'], [0, 'red']]) {
    const record = base(); record.observations = [observation('egfr', egfr)];
    assert.equal(headerMeasurements(record, { now }).renal.tone, tone, String(egfr));
    const html = renderHeaderMeasurements(record, { now });
    assert.match(html, new RegExp(`class="header-patient-renal renal-${tone}"`));
    assert.match(html, new RegExp(`class="icon header-renal-icon renal-${tone}"`));
    assert.ok(html.includes(`<span class="header-renal-value">${egfr}</span>`));
    assert.doesNotMatch(html, /CKD stage|Kidney failure/);
  }
});

test('missing, future and invalid renal data stays neutral and unsupported demographics do not receive an adult calculation', () => {
  const record = base();
  record.observations = [observation('egfr', -1), observation('egfr', NaN), observation('creatinine', 0), observation('egfr', 100, 'invalid'), observation('egfr', 110, '2026-12-05T08:00:00+02:00')];
  assert.equal(headerMeasurements(record, { now }).renal, null);
  const html = renderHeaderMeasurements(record, { now });
  assert.match(html, /header-renal-icon renal-unknown/);
  assert.match(html, /class="header-patient-renal renal-unknown"/);
  assert.match(html, /class="header-renal-value">—<\/span>/);
  assert.match(html, /No eGFR or creatinine result recorded/);
  assert.doesNotMatch(html, /renal-(green|yellow|orange|red)/);
  record.observations = [observation('creatinine', 80)];
  record.patient.age = 12;
  assert.equal(headerMeasurements(record, { now }).renal, null);
  record.patient.age = 58; record.patient.sex = 'Unknown';
  assert.equal(headerMeasurements(record, { now }).renal, null);
  record.observations.push(observation('egfr', 61));
  assert.equal(headerMeasurements(record, { now }).renal.egfr, 61, 'A recorded laboratory estimate remains available');
});

test('measurement labels retain units, source and dates, escape recorded text and honor field restrictions', () => {
  const record = base();
  record.vitals = [{ time: latest, values: { weight: 81.2 }, by: '<script>nurse</script>' }];
  record.observations = [observation('creatinine', 80, latest, { source: 'Chemistry <source>' })];
  const html = renderHeaderMeasurements(record, { now, stamp: value => 'STAMP ' + value });
  assert.match(html, /81\.2 kg/);
  assert.match(html, /165 cm/);
  assert.match(html, /mL\/min\/1\.73 m²/);
  assert.match(html, /class="header-patient-renal renal-green" role="img"/);
  assert.match(html, /CKD-EPI 2021/);
  assert.match(html, /Chemistry &lt;source&gt;/);
  assert.match(html, /STAMP 2026-12-04T08:00:00\+02:00/);
  assert.doesNotMatch(html, /<script>/);
  const user = { role: 'doctor', fieldAccess: { weightKg: 'none' } };
  assert.equal(headerMeasurements(record, { now, user }).weight, null);
  const hidden = renderHeaderMeasurements(record, { now, user });
  assert.doesNotMatch(hidden, /81\.2|kg|nurse/);
  assert.match(hidden, /165 cm/);
  assert.equal(renderHeaderMeasurements({ ...record, restricted: true }, { now }), '');
  assert.equal(headerMeasurements(null), null);
});

test('standalone physical measurements do not duplicate weight in inline vitals or remove it from full encounter context', () => {
  const record = base(); record.vitals = [{ time: latest, values: { weight: 81.2, heartRate: 78 } }];
  assert.match(renderHeaderVitals(record, { now }), /HR 78/);
  assert.doesNotMatch(renderHeaderVitals(record, { now }), /81\.2|kg/);
  assert.match(renderPatientContext(record, { now }), /81\.2/);
  record.vitals[0].values = { weight: 81.2 };
  assert.equal(renderHeaderVitals(record, { now }), '');
  setLanguage('et');
  try {
    record.observations = [observation('egfr', 59.5)];
    assert.match(renderHeaderMeasurements(record, { now }), /59,5/);
  } finally { setLanguage('en'); }
});

test('header vitals show NEWS2 only when the displayed set is complete', () => {
  const record = base();
  record.vitals = [{ time: latest, values: { respiratoryRate: 22, spo2: 95, oxygen: false, systolic: 105, heartRate: 95, consciousness: 'A', temperature: 37 } }];
  assert.match(renderHeaderVitals(record, { now }), /class="badge amber news-high"[^>]*>NEWS2 5</);
  delete record.vitals[0].values.temperature;
  assert.doesNotMatch(renderHeaderVitals(record, { now }), /NEWS2/);
});
