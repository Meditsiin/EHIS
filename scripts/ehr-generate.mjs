// Generated (fictional) volume data for the load test and the timed report tests. Rows are written straight into the
// tables in one transaction, in the shapes the API itself stores. Deterministic: the same seed gives the same data.
import { icd10 } from '../ehr/icd10.js';

const firstNames = ['Mari', 'Jaan', 'Kati', 'Peeter', 'Liis', 'Andres', 'Kadri', 'Toomas', 'Eva', 'Mart', 'Anna', 'Jüri', 'Helen', 'Rein', 'Tiina', 'Oliver', 'Sofia', 'Markus', 'Laura', 'Rasmus'];
const lastNames = ['Tamm', 'Saar', 'Sepp', 'Mägi', 'Kask', 'Kukk', 'Rebane', 'Ilves', 'Pärn', 'Koppel', 'Lepik', 'Kuusk', 'Raud', 'Vaher', 'Lill', 'Oja', 'Põder', 'Kivi', 'Mets', 'Luik'];
const phrases = [
  'Patient reports shortness of breath and productive cough for three days.', 'Community-acquired pneumonia suspected, chest radiograph ordered.',
  'Heart failure with peripheral oedema, furosemide dose increased.', 'Hyponatraemia on admission, fluid restriction started.',
  'Type 2 diabetes mellitus, glucose control reviewed with the patient.', 'Atrial fibrillation with controlled ventricular rate.',
  'Postoperative wound clean and dry, mobilising with physiotherapy.', 'Chronic kidney disease stage 3, creatinine stable.',
  'Patsient kaebab õhupuudust ja köha kolm päeva.', 'Kahtlus kogukonnatekkesele pneumooniale, tellitud rindkere röntgen.',
  'Südamepuudulikkus perifeersete tursetega, furosemiidi annust suurendati.', 'Hüponatreemia vastuvõtul, alustatud vedelikupiiranguga.',
  'Valu kõhus paremal all, kahtlus apenditsiidile.', 'Haav puhas ja kuiv, patsient liigub füsioterapeudi abiga.',
];
const kinds = ['clinical', 'nursing', 'consultation', 'physiotherapy'];
const authors = [['demo-andres', 'Andres Mägi'], ['demo-siim', 'Siim Pärn'], ['demo-jaana', 'Jaana Ilves'], ['demo-rasmus', 'Rasmus Kuusk']];
const locations = ['Internal medicine · Ward 4B', 'Surgery · Ward 2A', 'Emergency department', 'Cardiology clinic · Room 3', 'Family medicine clinic · Room 1'];
const types = ['Outpatient', 'Outpatient', 'Inpatient', 'Emergency'];
const labels = { Inpatient: 'Hospital admission', Outpatient: 'Outpatient visit', Emergency: 'Emergency visit' };
const destinations = ['Home', 'Home', 'Home', 'Other hospital', 'Nursing care', 'Deceased'];
const medicines = [['paracetamol', 'Paracetamol', '1 g', 'Oral'], ['furosemide', 'Furosemide', '40 mg', 'Intravenous'], ['enoxaparin', 'Enoxaparin', '40 mg', 'Subcutaneous'], ['amoxicillin', 'Amoxicillin', '500 mg', 'Oral']];
const modalities = ['xray', 'ct', 'us', 'mri'];

// Seeded pseudo-random numbers (mulberry32).
function random(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let value = Math.imul(seed ^ seed >>> 15, 1 | seed); value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value; return ((value ^ value >>> 14) >>> 0) / 4294967296; };
}
// Reserved demo namespace, deliberately rejected by the personal code validator.
export function personalCode(dob, sex, serial) {
  return '98' + String(serial).padStart(9, '0');
}

// Writes `patients` registered patients with encounters, notes and diagnoses spread over `year`. With `full`, also
// lab orders and results, prescriptions, observations, surgery requests and imaging orders (for reports only: these
// rows are not complete enough for the workspace view). `extraNotes` adds notes without patients for search volume.
export function generateData(db, { patients = 1000, year = 2026, encountersPerPatient = 2, notesPerEncounter = 2, full = false, extraNotes = 0, seed = 42, prefix = 'GEN' } = {}) {
  const next = random(seed), pick = items => items[Math.floor(next() * items.length)];
  const start = Date.UTC(year, 0, 1) - 2 * 3600e3, span = Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1);
  const moment = () => start + Math.floor(next() * span);
  const iso = ms => new Date(ms).toISOString();
  const tables = ['patients','notes','diagnoses','orders','lab_results','medications','vitals','operations','imaging_orders','encounters'];
  const counts = Object.fromEntries(tables.map(table => [table, 0]));
  const batches = new Map(tables.map(table => [table, []]));
  function flush(table) {
    const rows = batches.get(table);
    if (!rows.length) return;
    const keys = table === 'encounters' ? 'patient_id,id' : 'id';
    db.prepare(`INSERT INTO ${table} (${keys},data)
      SELECT ${keys},data FROM jsonb_to_recordset(?::jsonb) AS batch(patient_id text,id text,data text)
      ON CONFLICT(${keys}) DO UPDATE SET data=excluded.data`).run(JSON.stringify(rows));
    rows.length = 0;
  }
  function put(table, id, data, patientId) {
    const rows = batches.get(table);
    rows.push({ id, patient_id: patientId, data: JSON.stringify(data) });
    counts[table]++;
    if (rows.length >= 500) flush(table);
  }
  const codes = icd10.map(item => item.code);
  let sequence = 0;
  db.exec('BEGIN');
  try {
    for (let index = 1; index <= patients; index++) {
      const id = `${prefix}-${String(index).padStart(6, '0')}`, sex = next() < 0.5 ? 'Female' : 'Male';
      const birthYear = 1930 + Math.floor(next() * 90), dob = `${birthYear}-${String(1 + Math.floor(next() * 12)).padStart(2, '0')}-${String(1 + Math.floor(next() * 28)).padStart(2, '0')}`;
      const name = `${pick(firstNames)} ${pick(lastNames)}`;
      put('patients', id, { id, name, initials: name.split(' ').map(part => part[0]).join(''), personalCode: personalCode(dob, sex, index), dob, sex, age: year - birthYear, contact: { address: 'Proovi tn 1, Tallinn', phone: null, email: null, nextOfKin: null }, bloodType: 'Unknown', weightKg: null, location: { setting: 'Not in care' }, allergies: [], conditions: [], registeredAt: iso(start), registeredBy: 'Generated data', generated: true });
      for (let visit = 1; visit <= encountersPerPatient; visit++) {
        const type = pick(types), begin = moment(), end = begin + (type === 'Inpatient' ? (1 + Math.floor(next() * 7)) * 864e5 : (1 + Math.floor(next() * 4)) * 3600e3);
        const encounterId = `ENC-${prefix}-${index}-${visit}`;
        put('encounters', encounterId, { id: encounterId, label: labels[type], type, reason: pick(phrases).slice(0, 60), location: pick(locations), status: 'Completed', start: iso(begin), end: iso(end), ...(type === 'Inpatient' ? { dischargeDestination: pick(destinations) } : {}) }, id);
        put('diagnoses', `DX-${prefix}-${index}-${visit}`, { id: `DX-${prefix}-${index}-${visit}`, patientId: id, encounterId, code: pick(codes), kind: 'Main', certainty: 'Confirmed', onset: null, status: 'Active', onProblemList: false, authorId: 'demo-andres', author: 'Andres Mägi', time: iso(begin + 3600e3), version: 1 });
        for (let note = 1; note <= notesPerEncounter; note++) {
          const [authorId, author] = pick(authors), kind = pick(kinds), at = begin + Math.floor(next() * (end - begin)), noteId = `NOTE-${prefix}-${++sequence}`;
          put('notes', noteId, { id: noteId, patientId: id, encounterId, kind, title: `Generated ${kind} note`, noteDate: iso(at).slice(0, 10), body: `${pick(phrases)} ${pick(phrases)}`, authorId, author, time: iso(at), status: 'Signed', editable: false, version: 1 });
        }
        if (!full) continue;
        const ordered = begin + 1800e3, orderId = `ORD-${prefix}-${index}-${visit}`;
        put('orders', orderId, { id: orderId, patientId: id, encounterId, panelId: 'renal', testIds: ['sodium', 'potassium', 'creatinine'], timing: 'now', priority: next() < 0.2 ? 'urgent' : 'routine', scheduledAt: iso(ordered), status: 'ordered', createdAt: iso(ordered) });
        put('lab_results', `RES-${prefix}-${index}-${visit}`, { id: `RES-${prefix}-${index}-${visit}`, patientId: id, orderId, encounterId, label: 'Renal panel', time: iso(ordered), status: 'Released', releasedBy: 'Anneli Kõiv', releasedAt: iso(ordered + 7200e3), version: 1 });
        const [drugId, drug, dose, route] = pick(medicines);
        put('medications', `RX-${prefix}-${index}-${visit}`, { id: `RX-${prefix}-${index}-${visit}`, patientId: id, encounterId, drugId, name: drug, dose, route, frequency: 'Once daily', start: iso(begin + 5400e3), status: 'Stopped' });
        put('vitals', `OBS-${prefix}-${index}-${visit}`, { id: `OBS-${prefix}-${index}-${visit}`, patientId: id, values: { pulse: 60 + Math.floor(next() * 40) }, by: 'Jaana Ilves', recordedAt: iso(begin + 900e3), status: 'Recorded' });
        if (type === 'Inpatient') put('operations', `OP-${prefix}-${index}-${visit}`, { id: `OP-${prefix}-${index}-${visit}`, patientId: id, encounterId, label: 'Generated procedure', status: 'Done', priority: 'Elective', requestedAt: iso(begin + 3600e3), version: 1 });
        if (next() < 0.3) put('imaging_orders', `IMG-${prefix}-${index}-${visit}`, { id: `IMG-${prefix}-${index}-${visit}`, patientId: id, encounterId, modality: pick(modalities), priority: 'Routine', status: 'Released', createdAt: iso(begin + 2700e3), version: 1 });
      }
    }
    for (let index = 1; index <= extraNotes; index++) {
      const at = moment(), noteId = `NOTE-${prefix}-X${index}`;
      put('notes', noteId, { id: noteId, patientId: `${prefix}-X${index % 5000}`, encounterId: 'archive', kind: pick(kinds), title: 'Generated archive note', noteDate: iso(at).slice(0, 10), body: `${pick(phrases)} ${pick(phrases)} ${pick(phrases)}`, authorId: 'demo-andres', author: 'Andres Mägi', time: iso(at), status: 'Signed', editable: false, version: 1 });
    }
    for (const table of tables) flush(table);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return counts;
}
