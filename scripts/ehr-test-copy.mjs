// Build fresh pseudonymous test cases from selected patients. Never copy raw rows or free text.
// node scripts/ehr-test-copy.mjs --from source --to test --patients REG-000001,DEMO-2048 [--config]
import { PostgresDatabase, schemaFor } from '../server/ehr-postgres.mjs';
import { randomBytes, randomInt } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createEhrApi } from '../server/ehr-api.mjs';
import { openSecurity } from '../server/ehr-security.mjs';
import { patientRecords } from '../ehr/model.js';
import { ageOn } from '../ehr/adt.js';

const freshId = () => 'TEST-' + randomBytes(12).toString('hex');
const blankContact = { address: null, phone: null, email: null, nextOfKin: null };
const choice = (value, allowed) => allowed.includes(value) ? value : allowed[0];

// Project only known structured values. New tables, attachments, delivery queues, staff and narratives stay behind.
function copyCase(source, target, original, summary) {
  const patient = JSON.parse(source.prepare('SELECT data FROM patients WHERE id=?').get(original)?.data || 'null')
    || patientRecords.find(record => record.patient.id === original)?.patient;
  if (!patient) throw new Error('A selected patient was not found.');
  const id = freshId(), offset = randomInt(30, 731) * 86400000;
  const shift = time => Number.isFinite(Date.parse(time)) ? new Date(Date.parse(time) - offset).toISOString() : null;
  const dob = shift(patient.dob)?.slice(0, 10) || null;
  const count = table => { summary.tables[table] = (summary.tables[table] || 0) + 1; summary.rows++; };
  const write = (table, row) => {
    target.prepare(`INSERT INTO ${table}(id,data) VALUES (?,?)`).run(row.id, JSON.stringify(row));
    count(table);
  };
  write('patients', { id, name: 'Test Patient ' + id.slice(-8), initials: 'TP', personalCode: '9' + String(randomInt(1e10)).padStart(10, '0'),
    dob, age: dob ? ageOn(dob) : null, sex: choice(patient.sex, ['Unknown', 'Male', 'Female']), contact: blankContact,
    location: { setting: 'Not in care' }, allergies: [], conditions: [], bloodType: 'Unknown', weightKg: null,
    registeredAt: shift(patient.registeredAt), registeredBy: 'Test', pseudonymised: true });
  const encounters = new Map();
  for (const row of source.prepare('SELECT data FROM encounters WHERE patient_id=?').all(original)) {
    const item = JSON.parse(row.data), encounterId = freshId();
    encounters.set(item.id, encounterId);
    const type = choice(item.type, ['Outpatient', 'Emergency', 'Inpatient']);
    target.prepare('INSERT INTO encounters(patient_id,id,data) VALUES (?,?,?)').run(id, encounterId, JSON.stringify({
      id: encounterId, patientId: id, type, label: type, start: shift(item.start), end: shift(item.end),
      status: choice(item.status, ['Completed', 'Active', 'Cancelled', 'Planned']) }));
    count('encounters');
  }
  for (const table of ['notes', 'vitals', 'diagnoses']) {
    for (const row of source.prepare(`SELECT data FROM ${table} WHERE ehr_text(data,'$.patientId')=?`).iterate(original)) {
      const item = JSON.parse(row.data), base = { id: freshId(), patientId: id, encounterId: encounters.get(item.encounterId) || null, time: shift(item.time), version: 1 };
      if (table === 'notes') write(table, { ...base, kind: 'clinical', title: 'Test note', author: 'Test', body: '[Redacted]', status: 'Signed' });
      if (table === 'vitals') {
        const values = Object.fromEntries(Object.entries(item.values || {}).filter(([key, value]) => ['weight','height','hr','rr','spo2','temp','sbp','dbp','pain','pulse','temperature','heartRate','systolic','diastolic','respiratoryRate'].includes(key) && Number.isFinite(value)));
        if (Object.keys(values).length) write(table, { ...base, values, by: 'Test', status: 'Recorded' });
      }
      if (table === 'diagnoses' && /^[A-Z]\d\d(?:\.[A-Z0-9]{1,4})?$/.test(item.code)) write(table, { ...base, code: item.code, kind: choice(item.kind, ['Main', 'Secondary']), status: choice(item.status, ['Active', 'Resolved', 'Entered in error']) });
    }
  }
}

export function copyToTest({ from, to, patients = [], configuration = false, pseudonymise = true }) {
  if (pseudonymise !== true) throw new Error('Test copies must be pseudonymised.');
  if (path.resolve(from) === path.resolve(to) || schemaFor(from) === schemaFor(to)) throw new Error('Choose a test database different from the source database.');
  if (!patients.length && !configuration) throw new Error('Choose patients with --patients or the configuration with --config.');
  // Inspect existing metadata read-only before API startup can migrate the target or create keys.
  const productionError = 'The target is a production database. Copy only into a test, development or pre-production database (EHR_ENVIRONMENT=test).';
  if (process.env.EHR_ENVIRONMENT === 'production') throw new Error(productionError);
  let existing;
  try {
    existing = new PostgresDatabase(to, { readOnly: true });
    if (existing.tables().includes('ops_meta') && existing.prepare("SELECT value FROM ops_meta WHERE key='environment'").get()?.value === 'production') throw new Error(productionError);
  } catch (error) {
    if (existing || error.code !== '3F000') throw error; // Only a missing schema is a new destination.
  } finally { existing?.close(); }
  // Opening the target through the API creates its tables and applies the environment guard.
  createEhrApi({ databasePath: to }).close();
  const target = new PostgresDatabase(to), source = new PostgresDatabase(from, { readOnly: true });
  openSecurity(target, to); // the test database seals its own log entries with its own key
  try {
    const environment = target.prepare("SELECT value FROM ops_meta WHERE key='environment'").get()?.value;
    if (environment === 'production') throw new Error(productionError);
    const summary = { patients: patients.length, rows: 0, conflicts: 0, tables: {}, configuration };
    source.exec('BEGIN');
    target.exec('BEGIN');
    try {
      for (const id of new Set(patients)) copyCase(source, target, id, summary);
      if (configuration) {
        // Only non-identifying display preferences travel between environments.
        const settings = database => JSON.parse(database.prepare('SELECT data FROM app_settings WHERE id=1').get()?.data || '{}');
        const language = settings(source).defaultLanguage;
        if (['et', 'en'].includes(language)) target.prepare('INSERT INTO app_settings(id,data) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(JSON.stringify({ ...settings(target), defaultLanguage: language }));
      }
      target.appendLog('audit', 'admin', JSON.stringify({ action: 'test.synchronised', entityType: 'system', entityId: 'test-copy', patientId: 'admin', before: null, after: { patients: patients.length, rows: summary.rows, configuration, pseudonymised: pseudonymise }, role: 'clinician', userId: 'system', userName: 'Test environment copy', time: new Date().toISOString() }));
      target.exec('COMMIT');
    } catch (error) { target.exec('ROLLBACK'); throw error; }
    return summary;
  } finally { source.close(); target.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const option = name => { const index = process.argv.indexOf(name); return index >= 0 ? process.argv[index + 1] : null; };
  const root = fileURLToPath(new URL('..', import.meta.url));
  process.env.EHR_ENVIRONMENT ||= 'test';
  try {
    const summary = copyToTest({
      from: option('--from') || path.join(root, '.local-data', 'ehr'), to: option('--to') || path.join(root, '.local-data', 'ehr-test'),
      patients: (option('--patients') || '').split(',').map(id => id.trim()).filter(Boolean), configuration: process.argv.includes('--config'), pseudonymise: !process.argv.includes('--keep-identity'),
    });
    process.stdout.write(`Copied ${summary.patients} patient(s): ${summary.rows} rows${summary.conflicts ? `, ${summary.conflicts} skipped because the id is used by another test record` : ''}${summary.configuration ? ', display settings copied' : ''}.\n`);
  } catch (error) { process.stderr.write(error.message + '\n'); process.exitCode = 1; }
}
