// Demo calculations require a signed clinical review and pharmacy approval before administration.
import { addDays, tallinnDate } from './model.js';
import { parseRegimen, seedConfig } from './infection-oncology.js';

export const chemotherapySources = {
  bsa: 'https://www.nejm.org/doi/full/10.1056/NEJM198710223171717',
  folfox: 'https://www.eviq.org.au/medical-oncology/colorectal/adjuvant-and-neoadjuvant/637-colorectal-adjuvant-folfox6-modified-fluoro',
  ac: 'https://www.eviq.org.au/medical-oncology/breast/neoadjuvant-adjuvant/4104-breast-neoadjuvant-adjuvant-ac-doxorubicin-a',
  anthracycline: 'https://www.accessdata.fda.gov/drugsatfda_docs/label/2024/050629Orig1s033Correctedlbl.pdf',
};
const round = value => Math.round(value * 10) / 10;
export function bodySurface(heightCm, weightKg) {
  if (!Number.isFinite(heightCm) || heightCm < 50 || heightCm > 250 || !Number.isFinite(weightKg) || weightKg < 5 || weightKg > 400) throw Error('Enter height 50–250 cm and weight 5–400 kg.');
  return Math.round(Math.sqrt(heightCm * weightKg / 3600) * 10000) / 10000;
}
// The course keeps the scheme it was planned with; older courses without one use the seeded scheme of their protocol.
const regimenOf = course => parseRegimen(course.regimen || seedConfig.protocols.find(item => item.id === course.protocolId)?.regimen);
// The eGFR of the latest signed review, otherwise the one known when the course was planned.
const courseEgfr = course => (course.cycles || []).map(cycle => cycle.precheck?.egfr).filter(Number.isFinite).at(-1) ?? course.egfr;
// Doses per drug: mg/m² × BSA, mg/kg × weight, fixed mg (not reduced), carboplatin AUC × (GFR + 25) with GFR capped at 125 mL/min (Calvert),
// rounded to the drug's band (default 0.1 mg).
export function chemotherapyDoses(course, number, percent = 100, egfr = courseEgfr(course)) {
  const regimen = regimenOf(course);
  if (!regimen.length) throw Error('This scheme has no drugs with doses. An administrator adds them in Oncology > Catalogues.');
  if (!Number.isFinite(percent) || percent < 10 || percent > 100) throw Error('Enter a dose percentage from 10 to 100.');
  return regimen.map(drug => {
    if ((drug.basis === 'mg/m²' && !course.bsa) || (drug.basis === 'mg/kg' && !course.weightKg)) throw Error('Enter height 50–250 cm and weight 5–400 kg.');
    if (drug.basis === 'AUC' && !Number.isFinite(egfr)) throw Error('Enter the eGFR to calculate the carboplatin dose from the target AUC.');
    const full = { 'mg/m²': drug.base * course.bsa, 'mg/kg': drug.base * course.weightKg, AUC: drug.base * (Math.min(egfr, 125) + 25), mg: drug.base }[drug.basis];
    const dose = drug.basis === 'mg' ? full : full * percent / 100;
    return { id: drug.id, label: drug.label, route: drug.route, days: drug.days, basis: drug.basis, unit: 'mg', dose: round(Math.round(dose / drug.round) * drug.round), mgM2: drug.basis === 'mg/m²' ? drug.base * percent / 100 : null, barcode: `DEMO-CHEMO:${course.id}:${number}:${drug.id}` };
  });
}
// The product is paused after a reaction until a doctor records that the infusion continues.
export const infusionPaused = (cycle, drugId) => (cycle.administrations || []).filter(item => item.drugId === drugId && ['reaction', 'continue'].includes(item.action)).at(-1)?.action === 'reaction';
// Why a product cannot be started yet ('' when it can): the signed review and the pharmacist approval must be under 24 hours old.
export const reviewExpired = (cycle, now) => Date.parse(now) - Date.parse(cycle.precheck?.at) > 86400000;
export function startBlock(cycle, now) {
  if (!cycle.precheck?.eligible || !cycle.pharmacy) return 'A current clinical review and pharmacist approval are required.';
  if (reviewExpired(cycle, now)) return 'The clinical review and pharmacist approval have expired (older than 24 hours). Repeat them before starting.';
  return '';
}
// Latest neutrophils, platelets and eGFR of the record for the pre-cycle review, with their times.
export const latestCycleLabs = record => Object.fromEntries([['neutrophils', 'neut'], ['platelets', 'plt'], ['egfr', 'egfr']].map(([key, testId]) => [key, (record.observations || []).filter(item => item.testId === testId).toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time)).at(-1) || null]));
export function chemotherapyCheck(input) {
  for (const [key, max] of [['neutrophils', 100], ['platelets', 2000], ['egfr', 250]]) if (!Number.isFinite(input[key]) || input[key] < 0 || input[key] > max) throw Error('Enter valid neutrophils, platelets and eGFR results.');
  if (typeof input.toxicity !== 'string' || !input.toxicity.trim() || input.toxicity.length > 2000) throw Error('Document toxicity and the clinical decision.');
  // eviQ: delay below ANC 1.0 or platelets 75; eGFR <15 needs multidisciplinary advice.
  // 75–99 platelets and eGFR 15–59 need the prescriber's explicit review, not an invented renal dose reduction.
  const issues = [];
  if (input.neutrophils < 1) issues.push('Neutrophils below 1.0: delay and review');
  if (input.platelets < 75) issues.push('Platelets below 75: delay and review');
  if (input.egfr < 15) issues.push('eGFR below 15: multidisciplinary review required');
  if ((input.platelets < 100 || input.egfr < 60) && !input.riskReview?.trim()) issues.push('Document the renal or platelet risk review');
  return { eligible: !issues.length, issues };
}
export function reviseCycles(course, number, date, dosePercent, reason) {
  const selected = course.cycles.find(item => item.number === number);
  if (!selected || ['Given', 'Cancelled'].includes(selected.status)) throw Error('Choose an open treatment cycle.');
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || date < selected.date) throw Error('Choose the new cycle date on or after its current date.');
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 1000) throw Error('Enter the reason for the treatment change.');
  chemotherapyDoses(course, number, dosePercent);
  const days = Math.round((Date.parse(date) - Date.parse(selected.date)) / 86400000);
  return course.cycles.map(item => item.number < number || ['Given', 'Cancelled'].includes(item.status) ? item : { ...item, date: addDays(item.date, days), dosePercent, dosePlan: chemotherapyDoses(course, item.number, dosePercent), status: item.number === number ? 'Delayed' : 'Planned', precheck: null, pharmacy: null, administrations: [] });
}
// Doxorubicin-equivalent factors for the lifetime anthracycline dose (demo values; epirubicin is about half as cardiotoxic per mg/m²).
export const anthracyclines = { doxorubicin: 1, epirubicin: 0.5 };
export function draftAnthracyclineHistory(input, now) {
  if (!Object.hasOwn(anthracyclines, input?.drug)) throw Error('Choose doxorubicin or epirubicin.');
  if (!Number.isFinite(input.mgM2) || input.mgM2 <= 0 || input.mgM2 > 1500) throw Error('Enter the earlier dose from 1 to 1500 mg/m².');
  if (typeof input.source !== 'string' || !input.source.trim() || input.source.length > 300) throw Error('Enter where the earlier dose was given (source).');
  if (typeof input.date !== 'string' || !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(input.date) || input.date > tallinnDate(now)) throw Error('Enter the year or date of the earlier treatment, not in the future.');
  return { drug: input.drug, mgM2: input.mgM2, source: input.source.trim(), date: input.date };
}
export function oncologySummary(rows, patientId, now) {
  const own = rows.filter(item => item.patientId === patientId), courses = own.filter(item => item.type === 'course');
  const given = courses.flatMap(course => course.cycles.filter(cycle => cycle.status === 'Given').flatMap(cycle => (cycle.dosePlan || []).map(drug => ({ courseId: course.id, ...drug }))));
  const cumulative = [...new Set(given.map(item => item.id))].map(id => ({ id, label: given.find(item => item.id === id).label, doseMg: round(given.filter(item => item.id === id).reduce((sum, item) => sum + item.dose, 0)), mgM2: round(given.filter(item => item.id === id).reduce((sum, item) => sum + (item.mgM2 || 0), 0)) }));
  return { courses: courses.map(item => ({ id: item.id, label: item.label, status: item.status })), cumulative, history: own.filter(item => item.type === 'anthracycline'), anthracyclineMgM2: round([...cumulative.map(item => [item.id, item.mgM2]), ...own.filter(item => item.type === 'anthracycline').map(item => [item.drug, item.mgM2])].reduce((sum, [id, mgM2]) => sum + (anthracyclines[id] || 0) * mgM2, 0)), responses: own.filter(item => item.type === 'response'), next: courses.flatMap(course => course.cycles.filter(cycle => ['Planned', 'Delayed'].includes(cycle.status) && cycle.date >= tallinnDate(now)).map(cycle => ({ courseId: course.id, label: course.label, number: cycle.number, date: cycle.date }))).sort((a, b) => a.date.localeCompare(b.date)) };
}
