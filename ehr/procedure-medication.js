import { getDemoNow, homeCourseEnded, hospitalStop, isCurrentMedication } from './model.js';
import { register } from './medication-chart.js';

// ATC B01A includes platelet inhibitors (AC). Avoid treating thrombolytic enzymes (AD) as anticoagulants.
// Patient-supplied medicines can have a name only, without a formulary identifier or ATC.
const names = /\b(?:aspirin|aspiriin|asa|acetylsalicylic acid|atsetüülsalitsüülhape|thrombo ass|hjertemagnyl|clopidogrel|klopidogreel|plavix|ticagrelor|tikagreloor|brilique|prasugrel|prasugreel|efient|dipyridamole|dipüridamool|warfarin|varfariin|marevan|apixaban|apiksabaan|eliquis|rivaroxaban|rivaroksabaan|xarelto|edoxaban|edoksabaan|lixiana|dabigatran|dabigatraan|pradaxa|heparin|hepariin|enoxaparin|enoksapariin|clexane|inhixa|dalteparin|daltepariin|fragmin|nadroparin|nadropariin|fraxiparine|fondaparinux|fondapariinuks|arixtra)\b/i;
export function isProcedureMedicine(item) {
  const atc = item.atc || register[item.drugId]?.atc;
  return atc ? /^B01A(?:[ABCEF]|X05)/i.test(atc) : names.test([item.drugId, item.name, item.ingredient].join(' '));
}

// A planned dose, a registration timestamp and a prescription start are not administrations.
export function procedureMedication(record, now = getDemoNow()) {
  if (!record || record.restricted) return null;
  const at = Date.parse(now), meds = record.medications || [];
  const belongs = item => !item.patientId || item.patientId === record.patient.id;
  const hospital = meds.filter(item => belongs(item) && isProcedureMedicine(item) && item.status !== 'Entered in error');
  const current = hospital.filter(item => isCurrentMedication(item) && (!item.start || Date.parse(item.start) <= at) && (!item.end || Date.parse(item.end) > at));
  const home = (record.homeMedications || []).filter(item => belongs(item) && item.status === 'Taking' &&
    isProcedureMedicine(item) && !homeCourseEnded(item, now) && !hospitalStop(record, item));
  const byId = new Map(hospital.map(item => [item.id, item]));
  const latest = new Map();
  function include(entry) {
    const med = byId.get(entry.medicationId);
    if (!med || !belongs(entry) || entry.status === 'Entered in error' || !(Date.parse(entry.time) <= at)) return;
    const key = med.drugId || med.name.toLowerCase();
    if (!latest.has(key) || Date.parse(entry.time) > Date.parse(latest.get(key).time)) {
      latest.set(key, { name: med.name, time: entry.time, action: entry.action });
    }
  }
  // A corrected dose replaces the earlier row with the same id.
  const doses = new Map((record.doseRecords || []).filter(belongs).map(row => [row.id ?? row, row]));
  for (const dose of doses.values()) {
    if (dose.action === 'given') include(dose);
  }
  for (const event of record.infusionEvents || []) {
    if (['started', 'bag', 'stopped'].includes(event.action)) include(event);
  }
  return { current, home, doses: [...latest.values()].sort((a, b) => Date.parse(b.time) - Date.parse(a.time)) };
}
