// Fictional ward census: these charts deliberately have no care entries, so they are available for hands-on testing.
export const additionalMedicineDoctors = [
  { id: 'demo-helen', name: 'Helen Vaher', role: 'doctor', wardId: '4b', specialty: 'Internal medicine' },
  { id: 'demo-jaan', name: 'Jaan Koppel', role: 'doctor', wardId: '4b', specialty: 'Gastroenterology' },
  { id: 'demo-kristi', name: 'Kristi Oja', role: 'doctor', wardId: '4b', specialty: 'Internal medicine' },
  { id: 'demo-anu', name: 'Anu Sepp', role: 'doctor', wardId: '4a', specialty: 'Internal medicine' },
  { id: 'demo-peeter', name: 'Peeter Kivi', role: 'doctor', wardId: '4a', specialty: 'Cardiology' },
  { id: 'demo-merle', name: 'Merle Aas', role: 'doctor', wardId: '4a', specialty: 'Internal medicine' },
  { id: 'demo-mihkel', name: 'Mihkel Teder', role: 'doctor', wardId: '4a', specialty: 'Nephrology' },
  { id: 'demo-sirje', name: 'Sirje Kallas', role: 'doctor', wardId: '4a', specialty: 'Oncology' },
  { id: 'demo-oliver', name: 'Oliver Rebane', role: 'doctor', wardId: '4a', specialty: 'Endocrinology' },
];

// The group and row order determine the patient's ID and care team. A placement
// in another unit changes only the ward and bed, keeping existing charts intact.
const surgery = { department: 'General surgery', ward: 'Ward 3A' };
const hospice = { department: 'Palliative and hospice care', ward: 'Hospice' };
const census = {
  '4b': [
    ['Sofia Turner', '1948-02-11', 'Female', '21-3', 'Exertional breathlessness'],
    ['Oskar Lind', '1952-06-05', 'Male', 'INT-2', 'Peripheral oedema'],
    ['Emma Wilson', '1974-09-23', 'Female', 'INT-3', 'Symptomatic anaemia'],
    ['Hugo Martin', '1961-03-19', 'Male', 'INT-4', 'Fever of uncertain source'],
    ['Amelia Brooks', '1982-12-17', 'Female', '17-1', 'Persistent nausea and poor intake'],
    ['Ethan Reed', '1957-04-08', 'Male', '18-1', 'Falls assessment'],
    ['Isabel Foster', '1940-11-02', 'Female', '18-2', 'Dehydration'],
    ['Noah Clarke', '1969-07-14', 'Male', '18-3', 'Abnormal liver results'],
    ['Olivia Hayes', '1955-05-29', 'Female', '19-1', 'Unintentional weight loss'],
    ['Felix Moore', '1986-08-03', 'Male', '19-2', 'Recurrent abdominal discomfort'],
    ['Alice Morgan', '1946-01-21', 'Female', '19-3', 'Reduced exercise tolerance'],
    ['William Ross', '1938-10-12', 'Male', '19-4', 'Dizziness on standing'],
    ['Mia Cooper', '1978-04-30', 'Female', '19-5', 'Electrolyte disturbance'],
    ['Lucas Ward', '1964-02-18', 'Male', '19-6', 'Acute kidney injury'],
    ['Clara Evans', '1951-09-07', 'Female', '20-1', 'Persistent cough'],
    ['Henry Parker', '1943-06-26', 'Male', '20-2', 'General weakness'],
    ['Ella Hughes', '1990-03-16', 'Female', '20-3', 'Inflammatory marker elevation'],
    ['Arthur Price', '1971-11-09', 'Male', '20-4', 'Polyuria and thirst'],
    ['Grace Wood', '1959-08-25', 'Female', '20-5', 'Chest discomfort assessment'],
    ['Theo Scott', '1980-05-04', 'Male', '20-6', 'Persistent diarrhoea'],
    ['Lily Green', '1949-12-06', 'Female', '21-1', 'Confusion assessment'],
    ['Samuel Bell', '1966-10-31', 'Male', '21-2', 'Blood pressure assessment'],
  ],
  '4a': [
    ['Helena Adams', '1945-07-18', 'Female', 'INT-1', 'Worsening breathlessness'],
    ['Oscar Wright', '1953-02-24', 'Male', '31-4', 'Peripheral oedema'],
    ['Eva Collins', '1962-09-13', 'Female', 'INT-2', 'Symptomatic anaemia'],
    ['Daniel Baker', '1976-01-06', 'Male', '8-1', 'Recurrent fever', surgery],
    ['Anna Mitchell', '1988-06-22', 'Female', '3', 'Abdominal pain assessment', surgery],
    ['Max Carter', '1941-04-15', 'Male', '28-1', 'Falls assessment'],
    ['Freya Phillips', '1956-11-28', 'Female', '28-2', 'Dehydration'],
    ['Benjamin King', '1968-08-10', 'Male', '8-2', 'Abnormal liver results', surgery],
    ['Sophie Edwards', '1947-03-02', 'Female', '3', 'Poor appetite and weight loss', hospice],
    ['Adam Walker', '1983-05-20', 'Male', '8-3', 'Persistent nausea', surgery],
    ['Julia Hall', '1950-10-09', 'Female', '29-2', 'Reduced exercise tolerance'],
    ['Louis Allen', '1939-12-14', 'Male', '29-3', 'Postural dizziness'],
    ['Nina Young', '1972-06-03', 'Female', '29-4', 'Electrolyte disturbance'],
    ['Thomas Hill', '1960-02-27', 'Male', '29-5', 'Acute kidney injury'],
    ['Elise Lewis', '1944-09-16', 'Female', '4', 'Persistent cough', hospice],
    ['Alex Harris', '1981-07-07', 'Male', '30-1', 'General weakness'],
    ['Laura Nelson', '1958-01-30', 'Female', '7-2', 'Inflammatory marker elevation', surgery],
    ['Isaac Robinson', '1970-11-19', 'Male', '30-3', 'Hyperglycaemia assessment'],
    ['Sarah Campbell', '1965-04-12', 'Female', '30-4', 'Palpitations assessment'],
    ['David Murphy', '1992-08-26', 'Male', '30-5', 'Persistent diarrhoea'],
    ['Rose Kelly', '1942-05-11', 'Female', '30-6', 'Confusion assessment'],
    ['Peter Murray', '1954-12-23', 'Male', '31-1', 'Blood pressure assessment'],
    ['Violet Russell', '1979-02-05', 'Female', '31-2', 'Recurrent headache assessment'],
    ['James Stewart', '1963-10-17', 'Male', '8-4', 'Leg swelling assessment', surgery],
  ],
};

export const sparseWardPatients = Object.entries(census).flatMap(([wardId, rows]) => rows.map(([name, dob, sex, bed, admissionReason, unit], index) => {
  const teamId = wardId === '4b' ? 'TEAM-MED-C' : index < 12 ? 'TEAM-MED-D' : 'TEAM-MED-E';
  const wardDoctors = additionalMedicineDoctors.filter(person => person.wardId === wardId);
  const doctors = wardId === '4b' ? wardDoctors : wardDoctors.slice(index < 12 ? 0 : 3, index < 12 ? 3 : 6);
  const clinician = doctors[index % doctors.length];
  return {
    teamId, clinicianId: clinician.id, department: unit?.department ?? 'Internal medicine',
    patient: {
      id: `DEMO-${wardId === '4b' ? 2101 + index : 2201 + index}`, name, initials: name.split(' ').map(part => part[0]).join(''),
      dob, age: 2026 - Number(dob.slice(0, 4)) - (dob.slice(5) > '12-04' ? 1 : 0), sex, personalCode: '9900000' + (wardId === '4b' ? 2101 + index : 2201 + index),
      bloodType: 'Unknown', weightKg: 54 + index * 2, location: { setting: 'Inpatient', ward: unit?.ward ?? `Ward ${wardId.toUpperCase()}`, bed },
      clinician: clinician.name, encounterId: 'current', admission: `2026-12-${String(1 + index % 4).padStart(2, '0')}T08:00:00+02:00`, admissionReason,
      allergies: ['No known drug allergies'], conditions: ['No active conditions recorded'],
      observationTimes: ['06:00', '14:00', '22:00'].map(time => ({ time })),
      contact: { address: null, phone: null, email: null, nextOfKin: null },
    },
  };
}));

export const createSparseWardRecords = now => sparseWardPatients.map(({ patient, clinicianId, department }) => ({
  patient, observations: [], medications: [], homeMedications: [], notes: [], events: [], imaging: [], vitals: [],
  encounters: [{ id: 'current', label: 'Current admission', type: 'Inpatient', reason: patient.admissionReason, location: `${department} · ${patient.location.ward}`, responsibleUserId: clinicianId, status: 'Active', start: patient.admission, end: now }],
}));
