// Fictional reference data, independent of patient records. The codes are local demo
// identifiers. Never build suggestions from addresses entered on another chart.
import { foldSearch } from '../ehr/search.js';

const streets = [
  // Key, street, postcode, settlement, municipality, county, apartment buildings.
  ['NAI', 'Näidise tn', '10115', 'Tallinn', 'Tallinn', 'Harju maakond', [12, 14]],
  ['PRO', 'Proovi tee', '50103', 'Tartu', 'Tartu linn', 'Tartu maakond', [5]],
  ['KAT', 'Katse', '80010', 'Pärnu', 'Pärnu linn', 'Pärnu maakond', [7]],
  ['OPE', 'Õppe tn', '20301', 'Narva', 'Narva linn', 'Ida-Viru maakond', [2, 6]],
  ['DEM', 'Demo põik', '71004', 'Viljandi', 'Viljandi linn', 'Viljandi maakond', [8]],
  ['KUL', 'Prooviküla tee', '00001', 'Näidisküla', 'Näidisvald', 'Võru maakond', []],
];
const addresses = new Map();
for (const [key, street, postcode, settlement, municipality, county, blocks] of streets) {
  for (let house = 1; house <= 20; house++) {
    const building = String(house);
    const apartments = blocks.includes(house) ? Array.from({ length: 24 }, (_, i) => String(i + 1)) : [null];
    for (const apartment of apartments) {
      const number = building + (apartment ? '-' + apartment : '');
      const address = `${street} ${number}, ${postcode} ${settlement}`;
      const details = { id: `DEMO-${key}-${number}`, country: 'EE', county, municipality, settlement, street, building, apartment, postcode };
      addresses.set(address, details);
    }
  }
}

// Only exact address text has a structured match. Saving never depends on a search
// request, and editing a suggestion cannot leave a previous apartment ID attached.
export const addressDetails = address => addresses.get(address);
const index = [...addresses].map(([address, details]) => ({
  address, details, words: foldSearch([details.street, details.settlement, details.municipality, details.county].join(' ')).split(/\s+/),
}));

export function searchAddresses(query, page = 0) {
  const tokens = foldSearch(query).match(/[\p{L}\d]+/gu) || [];
  const terms = tokens.filter(token => /^\p{L}/u.test(token));
  const numbers = tokens.filter(token => /^\d/.test(token));
  const [house, flat, extra] = numbers.filter(n => n.length < 3);
  const postcodes = numbers.filter(n => n.length >= 3);
  const matches = index.filter(({ words, details }) => {
    if (!tokens.length || !terms.every(term => words.some(word => word.startsWith(term)))) return false;
    return !extra && (!house || house === details.building) && (!flat || flat === details.apartment)
      && postcodes.every(n => details.postcode.startsWith(n));
  });
  const size = 20;
  return { total: matches.length, rows: matches.slice(page * size, (page + 1) * size).map(({ address, details }) => ({ address, ...details })) };
}
