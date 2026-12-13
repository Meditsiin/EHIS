import { sample } from '../ehr/catalogue-data.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { references } from '../ehr/reference-view.js';
import { searchRows } from '../ehr/reference-search.js';
import { findIcd10, searchIcd10, validIcd10 } from '../ehr/icd10.js';
import { seedAdminConfig } from '../ehr/admin.js';
import { isProcedure, searchProcedures } from '../ehr/procedure-codes.js';
import { labLoinc, labQuantity, labTerms } from '../ehr/lab-codes.js';
import { labSearchTerms } from '../ehr/orders.js';
import { tests } from '../ehr/model.js';
import { checkFields, kinds, searchRfk } from '../ehr/specialties.js';

const systems = new Map(references.map(system => [system.key, system]));
test('bundled catalogues are complete, distinct, sourced and outside the editable configuration', () => {
  assert.equal(systems.size, references.length);
  assert.ok(sample ? systems.size === 5 : systems.size >= 100);
  for (const { key, source, rows } of references) {
    assert.ok(source.startsWith('https://'));
    assert.ok(rows.length && rows.every(([code, term]) => code && term), key);
    assert.equal(new Set(rows.map(([code]) => code)).size, rows.length, key);
  }
  assert.ok(seedAdminConfig.diagnosisCodes.length < 500);
  const active = systems.get('rhk10').rows.filter(([code]) => !code.includes('-'));
  const selectable = new Set(validIcd10(seedAdminConfig.diagnosisCodes).map(item => item.code));
  assert.ok(active.length >= (sample ? 8 : 37000) && active.every(([code]) => selectable.has(code)));
  assert.equal(searchRows(systems.get('atc').rows, 'A10BA02')[0][1].toLowerCase(), 'metformiin');
  assert.ok(systems.get('elhr').rows.filter(([code]) => /^\d+-\d$/.test(code)).length > (sample ? 40 : 4400));
});

test('RHK excludes retired codes and ranges, honours local validity and finds alternate terms', () => {
  for (const code of ['A90', 'N18.0', 'A00-B99', 'A00-A09']) assert.equal(findIcd10(code), null);
  assert.equal(searchIcd10('klassikaline koolera')[0].code, 'A00.0');
  assert.ok(searchIcd10('cholera').some(item => item.code === 'A00.9'));
  assert.equal(searchIcd10('a009')[0].et, 'Täpsustamata koolera');
  const local = [{ code: 'A00.9', label: 'Local label', et: 'Kohalik', validTo: '2026-02-01' }];
  assert.equal(findIcd10('A00.9', local, '2026-02-01').name, 'Local label');
  assert.equal(findIcd10('A00.9', local, '2026-02-02'), null);
  assert.ok(!searchIcd10('A00.9', 10, local, '2026-02-02').some(item => item.code === 'A00.9'));
});

test('NCSP excludes retired codes, blocks and standalone qualifiers. RFK records only categories.', () => {
  assert.equal(searchProcedures('AAA00', 1, true)[0][0], 'AAA00');
  assert.equal(isProcedure('AA064'), false);
  assert.equal(isProcedure('AAA'), false);
  assert.equal(isProcedure('ZCG50', true), false);
  assert.equal(isProcedure('ZCG50'), true);
  assert.equal(searchRfk('kondimine', 1)[0][0], 'd450');
  const field = kinds.rehabilitation.fields.find(item => item.key === 'rfk');
  assert.deepEqual(checkFields([field], { rfk: ['d450'] }), { rfk: ['d450'] });
  assert.throws(() => checkFields([field], { rfk: ['d4'] }));
});

test('mapped orders are searchable by ELHR code and name and retain their original quantities', () => {
  for (const [id, code] of Object.entries(labLoinc)) {
    assert.ok(tests[id] && labTerms(id).length >= 2, id);
    assert.ok(labSearchTerms(id).includes(code));
  }
  assert.ok(labSearchTerms('hb').includes('Hemoglobiin'));
  assert.deepEqual(labQuantity(81, 'µmol/L'), { value: 81, unit: 'µmol/L', code: 'umol/L', system: 'http://unitsofmeasure.org' });
  assert.deepEqual(labQuantity(3, 'local'), { value: 3, unit: 'local' });
});
