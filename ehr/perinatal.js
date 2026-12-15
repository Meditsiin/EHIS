// Clinical dates are Tallinn dates. Count days, including across clock changes, separately from hours since birth.
import { getDemoNow, tallinnDate, tallinnTimeToISO } from './model.js';

export function gestation(lmp, on = tallinnDate(getDemoNow())) {
  const days = Math.round((Date.parse(on + 'T12:00:00Z') - Date.parse(lmp + 'T12:00:00Z')) / 86400000);
  return { weeks: Math.floor(days / 7), days: days % 7 };
}

// Teaching intervals in the catalogue's units, by trimester. NHS Lothian Obstetric Emergencies Handbook p. 28
// https://admin.rightdecisions.scot.nhs.uk/media/okqjhwuh/ed-obstetric-emergencies.pdf
// Fibrinogen converted to g/L from https://www.ncbi.nlm.nih.gov/books/NBK615334/ (table 9.4).
// Urate in µmol/L from https://perinatology.com/Reference/Reference%20Ranges/Uric%20acid.htm
const trimesterRanges = {
  hb: [[116, 139], [97, 148], [95, 150]],
  plt: [[174, 391], [155, 409], [146, 429]],
  alp: [[17, 88], [25, 126], [38, 229]],
  alt: [[3, 30], [2, 33], [2, 25]],
  creatinine: [[35, 62], [35, 71], [35, 80]],
  fibrinogen: [[2.44, 5.1], [2.91, 5.38], [3.73, 6.19]],
  urate: [[119, 250], [143, 292], [184, 375]],
};

// NICE CG98, full guideline pp. 101–102 and the ≥38-week table. Linear interpolation between the table's
// six-hour points. Display and compare the same limits, rounded to one decimal place. Teaching use only.
// https://www.nice.org.uk/guidance/cg98/evidence/full-guideline-pdf-245411821#page=109
// https://www.nice.org.uk/guidance/cg98/chapter/recommendations#threshold-table
export function bilirubinThresholds(weeks, hours) {
  if (!Number.isInteger(weeks) || weeks < 23 || weeks > 44 || !(hours >= 0 && hours < 14 * 24)) return null;
  const rounded = value => Math.round(value * 10) / 10;
  if (weeks < 38) {
    const fraction = Math.min(hours / 72, 1);
    return { high: rounded(40 + (weeks * 10 - 140) * fraction), exchange: rounded(80 + (weeks * 10 - 80) * fraction) };
  }
  const table = [100, 125, 150, 175, 200, 212, 225, 237, 250, 262, 275, 287, 300, 312, 325, 337, 350];
  const index = Math.floor(hours / 6);
  const high = hours >= 96 ? 350 : rounded(table[index] + (table[index + 1] - table[index]) * (hours / 6 - index));
  return { high, exchange: rounded(Math.min(450, 100 + 50 * hours / 6)) };
}

export function perinatalReference(testId, patient, specialties = [], on) {
  if (testId === 'bilirubin') {
    const baby = specialties.findLast(item => item.kind === 'newborn' && item.status !== 'Entered in error');
    const birth = baby?.birth?.birthTime;
    if (!birth && (!patient?.dob || Date.parse(on) - Date.parse(patient.dob) > 15 * 86400000)) return null;
    const hours = (Date.parse(on) - Date.parse(birth || tallinnTimeToISO(patient.dob + 'T00:00'))) / 3600000;
    if (!(hours >= 0 && hours < 14 * 24)) return null;
    const weeks = baby?.values?.gestationalWeeks ?? baby?.birth?.gestationalWeeks;
    const limits = bilirubinThresholds(weeks, hours);
    // Unknown or unsupported gestation must never silently select the term curve or an adult interval.
    if (!limits) return { low: null, high: null, basis: 'Check gestational age before interpreting neonatal bilirubin', needsGestation: true };
    return { low: 0, ...limits, basis: 'Neonatal bilirubin thresholds', weeks, hours: Math.round(hours * 10) / 10, estimated: !birth };
  }
  if (!Object.hasOwn(trimesterRanges, testId)) return null;
  const pregnancy = specialties.findLast(item => item.kind === 'pregnancy' && item.status === 'Active');
  if (!pregnancy?.values.lmp) return null;
  const lmp = pregnancy.values.lmp, weeks = gestation(lmp, tallinnDate(on)).weeks;
  if (!(weeks >= 0 && weeks <= 44) || specialties.some(item => item.kind === 'birth' && item.status !== 'Entered in error'
    && Date.parse(item.values.birthTime) <= Date.parse(on) && tallinnDate(item.values.birthTime) >= lmp)) return null;
  const index = weeks < 14 ? 0 : weeks < 28 ? 1 : 2;
  const [low, high] = trimesterRanges[testId][index];
  return { low, high, trimester: index + 1, basis: ['Pregnancy, trimester I', 'Pregnancy, trimester II', 'Pregnancy, trimester III'][index] };
}
