import { ncsp } from './catalogue-data.js';
import { searchRows } from './reference-search.js';

const procedures = ncsp.rows.filter(([code]) => code.length === 5);
const codes = new Map(procedures.map(row => [row[0], row]));
export function clearProcedureSelections() { codes.clear(); }
export function rememberProcedure(row) { codes.set(row[0], row); }
export const isProcedure = (code, primary = false) => codes.has(code) && !(primary && code.startsWith('Z'));
export function procedureLabel(code, language) {
  const row = codes.get(code);
  return row && (language === 'en' && row[2] || row[1]);
}
export const searchProcedures = (query, limit, primary) => searchRows(procedures, query, limit, ([code]) => isProcedure(code, primary));
