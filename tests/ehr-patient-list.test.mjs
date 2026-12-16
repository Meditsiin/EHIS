import test from 'node:test';
import assert from 'node:assert/strict';
import { patientListRows, hospitalStays, lastDischarge } from '../ehr/patient-list.js';
import { projectCharts } from '../server/ehr-chart-sections.mjs';

const context = { teams: [], assignments: [{ patientId: 'current', teamIds: [], staffIds: ['demo-andres'] }] };
const stay = (id, end = '2026-12-04T10:00:00Z') => ({ id, type: 'Inpatient', status: 'Completed', end, dischargedBy: 'Doctor' });
const record = (id, encounters, dischargeDocuments = []) => ({ patient: { id }, encounters, dischargeDocuments });
const current = record('current', [{ id: 'active', type: 'Inpatient', status: 'Active' }, stay('earlier')]);
const former = { ...record('former', [stay('closed', '2026-12-03T10:00:00Z'), stay('unsigned')]), previousCareUserIds: ['demo-andres'] };
const options = { staffId: 'demo-andres', scope: 'mine' };

test('discharged scope includes former patients and the exact older stay of a readmitted patient', () => {
  assert.deepEqual(patientListRows([current, former], options, context).map(row => row.record.patient.id), ['current']);
  const colleague = { ...options, scope: 'colleague', user: { id: 'demo-siim' } };
  assert.deepEqual(patientListRows([current, former], colleague, context).map(row => row.record.patient.id), ['current']);
  const rows = patientListRows([current, former], { ...options, status: 'discharged' }, context);
  assert.deepEqual(rows.map(row => [row.encounter.id, row.count]), [['earlier', 1], ['unsigned', 2]]);
  assert.deepEqual(hospitalStays(former).map(row => row.id), ['unsigned', 'closed']);
  assert.equal(lastDischarge(former), '2026-12-04T10:00:00Z');
  assert.equal(lastDischarge(current), null, 'A readmission suppresses the previous discharge date');
  assert.equal(lastDischarge({ ...former, restricted: true }), null);
  assert.equal(lastDischarge(record('clinic', [{ ...stay('out'), type: 'Outpatient' }])), null);
  assert.equal(rows[0].record.encounters[0].status, 'Active');
  assert.deepEqual(patientListRows([current, former], { ...options, scope: 'previous' }, context).map(row => row.record.patient.id), ['former']);
  assert.deepEqual(patientListRows([current, former], { ...options, scope: 'all', status: 'current' }, context).map(row => row.record.patient.id), ['current']);
  assert.deepEqual(patientListRows([current, former], { ...options, staffId: 'demo-siim', status: 'discharged' }, context), []);
});

test('unfinished epikriis is scoped to the discharged stay and ignores external summaries and imported history', () => {
  const patient = record('other', [stay('signed'), stay('draft'), stay('missing'), { ...stay('imported'), dischargedBy: undefined }, { ...stay('cancelled'), status: 'Cancelled' }, { ...stay('outpatient'), type: 'Outpatient' }], [
    { kind: 'epicrisis', encounterId: 'signed', status: 'Signed' },
    { kind: 'epicrisis', encounterId: 'draft', status: 'Draft' },
    { kind: 'epicrisis', encounterId: 'missing', status: 'Signed', external: true },
  ]);
  const rows = patientListRows([patient], { ...options, scope: 'all', status: 'unfinished' }, context);
  assert.deepEqual(rows.map(row => [row.encounter.id, row.count]), [['draft', 2]]);
  assert.deepEqual(hospitalStays(patient, 'unfinished').map(item => item.id), ['draft', 'missing']);
  patient.dischargeDocuments[1].status = 'Signed';
  assert.deepEqual(patientListRows([patient], { ...options, scope: 'all', status: 'unfinished' }, context).map(row => row.encounter.id), ['missing']);
  assert.deepEqual(patientListRows([{ ...patient, restricted: true }], { ...options, scope: 'all', status: 'unfinished' }, context), [], 'Withheld documentation cannot be inferred as missing');
  assert.deepEqual(patientListRows([{ ...patient, restricted: true }], { ...options, scope: 'all', status: 'discharged' }, context), [], 'No discharge dates before reasoned access');
});

test('long charts preview the latest discharge and latest unfinished stay independently', () => {
  const visits = Array.from({ length: 60 }, (_, i) => stay('visit-' + i, new Date(Date.UTC(2026, 0, 1, i)).toISOString()));
  const summaries = visits.slice(10).map(item => ({ kind: 'epicrisis', encounterId: item.id, status: 'Signed' }));
  const chart = { ...record('current', visits, summaries), events: [], notes: [], imaging: [] };
  const [brief] = projectCharts({ records: [chart] }, new Set()).records;
  assert.equal(brief.encounters.length, 10);
  assert(!brief.deferredStays);
  assert.equal(lastDischarge(brief), visits.at(-1).end);
  for (const [status, count, id] of [['discharged', 60, 'visit-59'], ['unfinished', 10, 'visit-9']]) {
    const [row] = patientListRows([brief], { ...options, status }, context);
    assert.equal(row.count, count);
    assert.equal(row.encounter.id, id);
    assert.deepEqual(row.encounter, hospitalStays(chart, status)[0]);
  }
});

test('a clinician starts on a list with real patients: own, else the unit, else the team (SIM12)', async () => {
  const { defaultPatientScope, patientWardId } = await import('../ehr/patient-list.js');
  const { getDemoNow } = await import('../ehr/model.js');
  const inWard = (id, ward) => ({ patient: { id, location: { setting: 'Inpatient', ward } }, encounters: [{ id: 'current', type: 'Inpatient', status: 'Active' }] });
  const records = [inWard('a', 'Ward 4B'), inWard('b', 'Ward 4A'), inWard('ed', 'Emergency department')];
  const empty = { teams: [], assignments: [] };
  assert.equal(patientWardId(records[2].patient), 'ed');
  const pharmacist = { id: 'demo-apteek', role: 'pharmacist', wardId: '4b' };
  assert.equal(defaultPatientScope(records, pharmacist, empty), 'ward', 'An empty My patients is not the default');
  assert.deepEqual(patientListRows(records, { scope: 'ward', staffId: pharmacist.id, user: pharmacist, wardId: '4b' }, empty).map(row => row.record.patient.id), ['a']);
  assert.deepEqual(patientListRows(records, { scope: 'ward', staffId: 'x', wardId: 'ed' }, empty).map(row => row.record.patient.id), ['ed'], 'ED staff see the department');
  assert.equal(defaultPatientScope([...records, inWard('current', 'Ward 4A')], { id: 'demo-andres', wardId: '4b' }, context), 'mine');
  // Today's clinic patients are the clinic nurse's own, without being on the care team.
  const nurse = { id: 'demo-piret', role: 'nurse', specialty: 'Oncology', wardId: 'none' };
  const clinic = { ...empty, outpatient: { appointments: [{ patientId: 'b', clinic: 'Oncology', userId: 'demo-sirje', status: 'Booked', start: getDemoNow() }] } };
  assert.deepEqual(patientListRows(records, { scope: 'mine', staffId: nurse.id, user: nurse }, clinic).map(row => row.record.patient.id), ['b']);
  assert.deepEqual(patientListRows(records, { scope: 'mine', staffId: nurse.id, user: { ...nurse, specialty: 'Cardiology' } }, clinic), []);
});

test('unseen patients: baseline on first sight, cleared by opening or leaving the list, new again on return', async () => {
  const { unseenPatients } = await import('../ehr/patient-list.js');
  assert.deepEqual(unseenPatients(['a', 'b'], undefined), { unseen: [], seen: ['a', 'b'] });
  assert.deepEqual(unseenPatients(['a', 'b', 'c'], ['a', 'b']).unseen, ['c']);
  assert.deepEqual(unseenPatients(['a', 'b', 'c'], ['a', 'b'], 'c'), { unseen: [], seen: ['a', 'b', 'c'] });
  const left = unseenPatients(['a'], ['a', 'b']);
  assert.deepEqual(left, { unseen: [], seen: ['a'] });
  assert.deepEqual(unseenPatients(['a', 'b'], left.seen).unseen, ['b']);
});
