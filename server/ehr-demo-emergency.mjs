import { simulatedIdentity } from './ehr-adt.mjs';
import { getDemoNow } from '../ehr/model.js';

// Fictional teaching cases. Times are offsets from the start of this demo session.
const cases = [
  {
    name: 'Helmi Lumelaid', dob: '1954-03-21', sex: 'Female', minutesAgo: 35,
    complaint: 'Fall at home with left hip pain', arrivalMode: 'Ambulance', careLevel: 'General',
    level: 3, bay: 'M1', values: { systolic: 142, diastolic: 83, heartRate: 91, respiratoryRate: 18, spo2: 97, temperature: 36.7 },
  },
  {
    name: 'Rasmus Kivioja', dob: '2002-07-16', sex: 'Male', minutesAgo: 24,
    complaint: 'Small cut on left forearm', arrivalMode: 'Self-presented', careLevel: 'Ambulatory',
    level: 4, bay: 'A1', status: 'Ready for disposition',
    values: { systolic: 122, diastolic: 74, heartRate: 78, respiratoryRate: 15, spo2: 99, temperature: 36.5 },
  },
  {
    name: 'Katrin Pilvemäe', dob: '1982-05-22', sex: 'Female', minutesAgo: 18,
    complaint: 'Abdominal pain and nausea since morning', arrivalMode: 'Referred', careLevel: 'General',
    level: 3, values: { systolic: 125, diastolic: 78, heartRate: 89, respiratoryRate: 17, spo2: 98, temperature: 37.3 },
  },
  {
    name: 'Siim Vaherlaas', dob: '1993-11-09', sex: 'Male', minutesAgo: 11,
    complaint: 'Right ankle pain after a twisting injury', arrivalMode: 'Self-presented', careLevel: 'Ambulatory',
    level: 4, values: { systolic: 128, diastolic: 79, heartRate: 80, respiratoryRate: 16, spo2: 99, temperature: 36.6 },
  },
  {
    name: 'Liina Suveorg', dob: '1967-02-08', sex: 'Female', minutesAgo: 3,
    complaint: 'Dizziness on standing', arrivalMode: 'Self-presented', careLevel: 'General',
  },
  {
    name: 'Arvo Metsalaas', dob: '1962-08-25', sex: 'Male', expectedIn: 8,
    complaint: 'Chest pain, ambulance en route', arrivalMode: 'Ambulance', careLevel: 'General',
  },
  {
    name: 'Elvi Kasesalu', dob: '1949-10-12', sex: 'Female', minutesAgo: 6,
    complaint: 'Severe respiratory distress', arrivalMode: 'Ambulance', careLevel: 'Intensive',
    level: 1, bay: 'R1', doctorId: 'demo-liis',
    values: { systolic: 101, diastolic: 62, heartRate: 123, respiratoryRate: 32, spo2: 87, oxygen: true, temperature: 37.7 },
  },
  {
    name: 'Peeter Rohevald', dob: '1956-04-04', sex: 'Male', minutesAgo: 9,
    complaint: 'Sudden speech difficulty and right arm weakness, suspected stroke', arrivalMode: 'Ambulance', careLevel: 'Intensive',
    level: 2, bay: 'R2', nurseId: 'demo-jaana',
    values: { systolic: 176, diastolic: 95, heartRate: 86, respiratoryRate: 18, spo2: 97, temperature: 36.6 },
  },
  {
    name: 'Merle Laanemeri', dob: '1997-09-14', sex: 'Female', minutesAgo: 47,
    complaint: 'Right lower abdominal pain, suspected appendicitis', arrivalMode: 'Referred', careLevel: 'General',
    level: 3, bay: 'M2', doctorId: 'demo-mart', status: 'Awaiting results',
    values: { systolic: 119, diastolic: 75, heartRate: 96, respiratoryRate: 18, spo2: 99, temperature: 37.9 },
    lab: { panelId: 'fbc', timing: 'now', priority: 'routine' },
  },
  {
    name: 'Erik Põllusaar', dob: '1980-11-18', sex: 'Male', minutesAgo: 54,
    complaint: 'Head injury after a bicycle fall', arrivalMode: 'Self-presented', careLevel: 'General',
    level: 3, bay: 'M3', nurseId: 'demo-jaana', status: 'Awaiting results',
    values: { systolic: 132, diastolic: 80, heartRate: 83, respiratoryRate: 17, spo2: 98, temperature: 36.8 },
    imaging: { studyId: 'imaging-ct', modality: 'ct', region: 'head', contrast: false, priority: 'Urgent',
      question: 'Head injury after bicycle fall. Is there intracranial bleeding?', scheduledAt: null },
  },
  {
    name: 'Leida Talvelaht', dob: '1947-01-30', sex: 'Female', minutesAgo: 96,
    complaint: 'Fever and cough, pneumonia', arrivalMode: 'Referred', careLevel: 'General',
    level: 3, bay: 'I1', ward: 'Ward 4B',
    values: { systolic: 128, diastolic: 72, heartRate: 88, respiratoryRate: 20, spo2: 95, temperature: 38.2 },
  },
  {
    name: 'Oskar Tuulemäe', dob: '1990-06-07', sex: 'Male', minutesAgo: 252,
    complaint: 'Itchy skin rash for two weeks', arrivalMode: 'Self-presented', careLevel: 'Ambulatory',
    level: 5, values: { systolic: 120, diastolic: 76, heartRate: 72, respiratoryRate: 14, spo2: 99, temperature: 36.5 },
  },
];

// Use the clinical workflows so that chart events, observations, NEWS2 and
// visit versions stay consistent with edits made from the board.
export function seedEmergencyDemo(post, doctor) {
  const now = Date.parse(getDemoNow());
  const entries = [];
  function save(route, body) {
    const changes = [post(route, body, doctor)].flat();
    entries.push(...changes);
    return changes.at(-1).after;
  }
  for (const [index, item] of cases.entries()) {
    const { name, dob, sex, minutesAgo, expectedIn, complaint, arrivalMode, careLevel, level, values, bay } = item;
    const { id: patientId } = save('/patients', {
      name, personalCode: 'DEMO-ER-' + (index + 1), [simulatedIdentity]: { dob, sex },
      contact: { address: null, phone: null, email: null, nextOfKin: null },
    });
    const visit = save('/emergency/arrivals', {
      patientId, expected: expectedIn !== undefined, time: new Date(now + (expectedIn ?? -minutesAgo) * 60000).toISOString(),
      complaint, arrivalMode, careLevel,
    });
    if (!level) continue;
    const route = `/emergency/${patientId}/${visit.encounterId}/`;
    const triaged = save(route + 'triage', {
      expectedVersion: visit.version, wristband: patientId, system: 'mts', level, complaint,
      values: { oxygen: false, consciousness: 'A', ...values },
    });
    if (!bay) continue;
    const assigned = save(route + 'update', {
      expectedVersion: triaged.version, bay, doctorId: item.doctorId ?? doctor.id, nurseId: item.nurseId ?? 'demo-toomas',
      status: item.status,
    });
    const encounterId = visit.encounterId;
    if (item.lab) save('/orders', { patientId, encounterId, ...item.lab });
    if (item.imaging) save('/imaging-orders', { patientId, encounterId, ...item.imaging });
    if (item.ward) save(route + 'depart', {
      expectedVersion: assigned.version, disposition: 'Admitted to ward', wristband: patientId,
      ward: item.ward, bed: null, reason: complaint, responsibleUserId: doctor.id, receivingNurseId: assigned.nurseId,
    });
  }
  return entries;
}
