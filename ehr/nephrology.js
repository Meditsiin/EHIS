// Nephrology and dialysis rules shared by the browser and the API: kidney replacement therapy, dialysis access and its
// complications, PD peritonitis, transplant follow-up and drug levels. The record forms themselves are kinds in ehr/specialties.js.
import { tests, doseSchedule, getDemoNow, tallinnDate, addDays } from './model.js';
import { organisms } from './infection-oncology.js';
import { releasedStatuses } from './lab-results.js';

export const rrtPlans = ['Haemodialysis', 'Peritoneal dialysis', 'Conservative care', 'Kidney transplantation'];
export const dialysisMethods = ['Haemodialysis', 'Haemodiafiltration', 'Home haemodialysis', 'Peritoneal dialysis (CAPD)', 'Peritoneal dialysis (APD)', 'CRRT (CVVHDF)'];
export const accessTypes = ['Arteriovenous fistula', 'Arteriovenous graft', 'Tunnelled dialysis catheter', 'Non-tunnelled dialysis catheter', 'Peritoneal dialysis catheter'];
// How an access was made (PD catheters laparoscopically or open, dialysis catheters by the Seldinger technique).
export const accessTechniques = ['Open surgical', 'Laparoscopic', 'Percutaneous (Seldinger)', 'Image-guided (radiology)'];
// Timed events of a kidney replacement therapy record: start, modality changes, pauses (e.g. CRRT off for theatre) and hourly CRRT balance.
export const krtEvents = ['Therapy started', 'Modality changed', 'Paused', 'Resumed', 'Hourly CRRT balance', 'Therapy stopped'];
// The latest start, pause, resume or stop decides whether the therapy is running now.
const therapyState = item => (item?.entries || []).filter(entry => ['Therapy started', 'Paused', 'Resumed', 'Therapy stopped'].includes(entry.event)).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1)?.event;
export const krtPaused = item => therapyState(item) === 'Paused';
export const receivingPD = record => (record.specialties || []).some(item =>
  item.kind === 'kidneyReplacement' && item.status === 'Active' && !item.values.predialysis &&
  item.values.dialysisStart && item.values.dialysisStart <= tallinnDate(getDemoNow()) &&
  ['Peritoneal dialysis (CAPD)', 'Peritoneal dialysis (APD)'].includes(item.values.dialysisMethod) &&
  !['Paused', 'Therapy stopped'].includes(therapyState(item)));
export const accessChanges = ['Revision operation', 'Angioplasty (PTA)', 'Thrombectomy', 'Catheter exchange', 'Catheter repositioning', 'Ligation or removal', 'Other change'];
// [id, label, access type]: a permanent dialysis catheter is a tunnelled one; "other" complications need a description.
export const accessComplications = [
  ['avf-thrombosis', 'AVF thrombosis', 'Arteriovenous fistula'], ['avf-stenosis', 'AVF stenosis', 'Arteriovenous fistula'], ['avf-infection', 'AVF infection', 'Arteriovenous fistula'], ['avf-other', 'AVF: other complication', 'Arteriovenous fistula'],
  ['avg-thrombosis', 'AVG thrombosis', 'Arteriovenous graft'], ['avg-stenosis', 'AVG stenosis', 'Arteriovenous graft'], ['avg-infection', 'AVG infection', 'Arteriovenous graft'], ['avg-other', 'AVG: other complication', 'Arteriovenous graft'],
  ['catheter-thrombosis', 'Permanent dialysis catheter thrombosis', 'Tunnelled dialysis catheter'], ['catheter-infection', 'Permanent dialysis catheter infection', 'Tunnelled dialysis catheter'],
  ['catheter-exit', 'Permanent dialysis catheter dislodgement', 'Tunnelled dialysis catheter'], ['catheter-other', 'Permanent dialysis catheter: other complication', 'Tunnelled dialysis catheter'],
];
// ISPD 2022 episode types: relapsing, recurrent and repeat episodes follow an earlier episode; a relapse is not a new episode in the rate.
export const peritonitisEpisodes = ['New episode', 'Relapsing', 'Recurrent', 'Repeat', 'Refractory'];
export const followingEpisodes = ['Relapsing', 'Recurrent', 'Repeat'];
export const peritonitisOutcomes = ['Cured', 'Catheter removed', 'Transferred to haemodialysis', 'Died'];
export const plannedFollowUp = ['Protocol graft biopsy', 'Indication graft biopsy', 'Control tests', 'Clinic visit', 'Immunosuppression review'];

const byTime = (a, b) => Date.parse(a.time) - Date.parse(b.time);
const day = 86400000;
export const latestResult = (record, testId) => (record?.observations || []).filter(item => item.testId === testId && (!item.status || releasedStatuses.includes(item.status))).toSorted(byTime).at(-1) || null;
const live = (record, kind) => (record?.specialties || []).filter(item => item.kind === kind && item.status !== 'Entered in error');

// A booked or held nephrology appointment (clinic or doctor's specialty) in the last six months.
export function nephrologyVisitWithin(record, appointments = [], people = [], now = getDemoNow(), days = 183) {
  const end = Date.parse(now), start = end - days * day;
  return appointments.some(item => item.patientId === record.patient.id && !['Cancelled', 'No-show'].includes(item.status) && Date.parse(item.start) <= end && Date.parse(item.start) >= start
    && (item.clinic === 'Nephrology' || people.find(person => person.id === item.userId)?.specialty === 'Nephrology'));
}
export const predialysisCandidate = record => (latestResult(record, 'egfr')?.value ?? Infinity) < 20;
// Suggest the programme only while the patient has no open kidney replacement therapy record.
export function predialysisHint(record, now = getDemoNow()) {
  if ((record.specialties || []).some(item => item.kind === 'kidneyReplacement' && item.status === 'Active')) return null;
  const measured = latestResult(record, 'egfr');
  return measured && Date.parse(measured.time) <= Date.parse(now) && Number.isFinite(measured.value) && measured.value >= 0 && measured.value < 20 ? measured : null;
}

// Drug level: the sample time and the last dose given before it (from the administration record), with the hours between.
export function drugLevel(record, observation) {
  const test = tests[observation.testId], date = tallinnDate(observation.time), sampled = Date.parse(observation.time);
  const medications = (record.medications || []).filter(item => item.drugId === test?.drugId);
  const given = doseSchedule({ ...record, medications }, addDays(date, -2), 3).flatMap(row => row.doses.map(dose => ({ dose, medication: row.medication })))
    .map(({ dose, medication }) => ({ at: dose.record?.time || dose.effectiveAt, medication, status: dose.status })).filter(item => item.status === 'Given' && Date.parse(item.at) <= sampled)
    .toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
  return { testId: observation.testId, value: observation.value, sampledAt: observation.time, lastDoseAt: given?.at || null, dose: given ? `${given.medication.name} ${given.medication.dose}` : null, hours: given ? Math.round((sampled - Date.parse(given.at)) / 360000) / 10 : null };
}

// Follow-up plan state: each control test with its last result and next due date, drug levels and the open planned items.
export function followUpState(plan, record, now = getDemoNow()) {
  const today = tallinnDate(now);
  const controls = plan.values.monitoringTests.map(testId => {
    const last = latestResult(record, testId), due = last ? addDays(tallinnDate(last.time), plan.values.monitoringDays) : today;
    return { testId, last, due, overdue: due <= today };
  });
  const levels = Object.values(tests).filter(test => test.drugId).map(test => latestResult(record, test.id)).filter(Boolean).map(item => drugLevel(record, item));
  const planned = (plan.entries || []).map((entry, index) => ({ ...entry, index })).filter(entry => !entry.done).toSorted((a, b) => a.due.localeCompare(b.due));
  return { controls, levels, planned };
}

// Culture organisms of a linked result, as the report and the record show them.
export function cultureOrganisms(row) {
  if (typeof row?.micro?.growth !== 'boolean') return ['No culture linked'];
  if (!row.micro.growth) return ['Culture negative'];
  return row.micro.organisms.map(entry => organisms.find(item => item.id === entry.organismId)?.label || entry.organismId);
}

// Centre report over the charts given: access complications and PD peritonitis (ISPD rate per patient-year on PD) in [from, to].
export function dialysisReport(records, labRows, { from, to }) {
  const inPeriod = date => date >= from && date <= to, rows = [];
  const complications = records.flatMap(record => live(record, 'accessComplication').filter(item => inPeriod(item.values.date)).map(item => {
    const access = live(record, 'dialysisAccess').find(entry => entry.id === item.values.accessId);
    return { patientId: record.patient.id, name: record.patient.name, date: item.values.date, complication: item.values.complication, detail: item.values.detail, access: access?.values.type || null };
  }));
  const counts = accessComplications.map(([id, label, type]) => ({ id, label, type, count: complications.filter(item => item.complication === id).length }));
  let patientDays = 0;
  for (const record of records) {
    // shortcut: exposure uses the current method and dates of the kidney replacement record; a method change made by editing is not split into periods.
    for (const item of live(record, 'kidneyReplacement').filter(entry => /^Peritoneal/.test(entry.values.dialysisMethod || '') && entry.values.dialysisStart)) {
      const end = [to, item.values.transplantedOn, item.status === 'Closed' && item.statusAt ? tallinnDate(item.statusAt) : null].filter(Boolean).toSorted()[0];
      const start = item.values.dialysisStart > from ? item.values.dialysisStart : from;
      if (end >= start) patientDays += (Date.parse(end + 'T12:00:00Z') - Date.parse(start + 'T12:00:00Z')) / day + 1;
    }
    for (const item of live(record, 'peritonitis').filter(entry => inPeriod(entry.values.onset))) {
      const culture = labRows.find(row => row.id === item.values.cultureId && row.patientId === record.patient.id);
      rows.push({ patientId: record.patient.id, name: record.patient.name, onset: item.values.onset, episode: item.values.episode, outcome: item.values.outcome, organisms: !culture && item.values.organism ? [item.values.organism] : cultureOrganisms(culture) });
    }
  }
  const counted = rows.filter(item => item.episode !== 'Relapsing').length, patientYears = Math.round(patientDays / 365.25 * 100) / 100;
  const organismCounts = Object.entries(Object.groupBy(rows.flatMap(item => item.organisms), name => name)).map(([organism, list]) => ({ organism, count: list.length })).toSorted((a, b) => b.count - a.count || a.organism.localeCompare(b.organism));
  return { from, to, complications: complications.toSorted((a, b) => a.date.localeCompare(b.date)), counts, peritonitis: { episodes: rows.toSorted((a, b) => a.name.localeCompare(b.name) || a.onset.localeCompare(b.onset)), counted, patientYears, rate: patientYears ? Math.round(counted / patientYears * 100) / 100 : null, organisms: organismCounts } };
}
