import { elhr } from './catalogue-data.js';
// Explicit links to ELHR. Leave tests with an ambiguous specimen, method or
// reporting scale local. Never infer a LOINC code from a similar display name.

import { labLoinc, orderCodes } from './lab-mappings.js';
export { labLoinc };
const rows = new Map(elhr.rows.map(row => [row[0], row]));
export const labCodeTerms = code => rows.get(code)?.filter(Boolean) || [];
export const labTerms = id => labCodeTerms(labLoinc[id] || orderCodes[id]);

// UCUM is case sensitive. Preserve the hospital's value and human-readable unit.
const ucum = {
  '×10⁹/L': '10*9/L', '×10¹²/L': '10*12/L', 'µmol/L': 'umol/L', 'µg/L': 'ug/L', '/µL': '/uL',
};
for (const unit of ['%', 'g/L', 'fL', 'pg', 'mmol/L', 'mmol/mol', 'U/L', 'kU/L', 'mU/L', 'mg/L', 'ng/L', 'pmol/L', 's', 'kPa']) ucum[unit] = unit;
export function labQuantity(value, unit) {
  const code = ucum[unit];
  return code ? { value, unit, system: 'http://unitsofmeasure.org', code } : { value, unit };
}
