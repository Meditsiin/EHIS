import { sample } from '../ehr/catalogue-data.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { nationalTariffs, operationChoices, serviceChoices, imagingChoices } from '../ehr/demo-catalogues.js';
import { searchProducts, productResults, spcUrl } from '../ehr/product-register.js';
import { codeRow } from '../ehr/billing.js';
import { defaultOrderConfig, seedSlots, studyHoursRows, openSlotById, prerequisites, orderCatalogue, searchCatalogue, studiesOf, checkSlot } from '../ehr/orders.js';
import { availableStudyDates } from '../ehr/study-scheduling.js';
import { findImagingStudies } from '../ehr/radiology.js';
import { servicesFor } from '../ehr/or-icu.js';

const config = defaultOrderConfig;
test('national tariffs retain price windows and do not replace unrelated demo billing codes', () => {
  assert.equal(nationalTariffs.size, sample ? 3 : 2625);
  for (const [id, service] of nationalTariffs) {
    assert.equal(id, 'tk-' + service.codes);
    assert.ok(service.label && Number.isFinite(service.price));
    assert.ok(service.validFrom <= '2026-12-12' && (!service.validTo || service.validTo >= '2026-12-12'));
  }
  const row = { tariffId: 'tk-6301', label: 'Spirograafia', source: 'procedure:*' };
  const coded = date => codeRow({ ...row, date }, { services: [] });
  assert.equal(coded('2026-04-01').price, 24.79);
  assert.deepEqual(coded('2026-03-31').codes, []);
  const ops = operationChoices([]);
  assert.equal(ops.filter(item => item.hif).length, sample ? 1 : 585);
  assert.ok(!ops.some(item => item.ncsp.startsWith('Z')));
  const ncsp = ops.find(item => item.ncsp === 'JEA10');
  assert.deepEqual(servicesFor(ncsp, 'Operation completed', { codes: [] }, '2026-12-04'), []);
});

test('named studies stay searchable and carry the configured modality and unit prerequisites', () => {
  const studies = imagingChoices(config).filter(item => item.code);
  assert.equal(studies.length, sample ? 2 : 1046);
  assert.equal(new Set(studies.map(item => item.id)).size, studies.length);
  const brain = findImagingStudies(config, 'MRI brain contrast').find(item => item.code);
  assert.ok(brain.contrast && brain.modality === 'MRI');
  assert.ok(prerequisites(config, studiesOf(config).find(item => item.id === brain.id)).some(field => field.label === 'Metal fragments'));
  assert.ok(!imagingChoices({ ...config, imaging: config.imaging.filter(item => item.id !== 'imaging-mr') }).some(row => row.code && row.modality === 'MRI'));
  const all = orderCatalogue(config);
  for (const [term, id] of [[brain.code, 'imaging:' + brain.id], ['osofagogastroduodenoskoopia', 'service:tk-7551'], ['JEA10', 'surgery:ncsp-JEA10'], ['10901', 'surgery:tk-10901']]) {
    assert.ok(searchCatalogue(all, term).some(row => row.id === id), term);
  }
  assert.equal(serviceChoices(config).find(row => row.id === 'tk-7551').specialty, 'Endoscopy');
});

test('national procedure hours are bookable, reject overlaps and respect saved closures', () => {
  const study = studiesOf(config).find(item => item.id === 'tk-6301');
  const book = { config, slots: seedSlots, serviceOrders: [] };
  const date = seedSlots.at(-1).date;
  const [slot] = studyHoursRows(seedSlots, { studyId: study.id, date });
  assert.ok(availableStudyDates(study, book).some(row => row.day === date));
  assert.deepEqual(openSlotById(seedSlots, slot.id), slot);
  assert.throws(() => checkSlot(slot, book), /overlap/);
  const closed = { ...book, slots: [...seedSlots, { ...slot, status: 'Closed' }] };
  assert.ok(!availableStudyDates(study, closed).some(row => row.day === date));
});

test('Ravimiregister search preserves exact package SPC links and missing documents', () => {
  const all = searchProducts();
  const packages = all.flatMap(row => row.packages.map(([code]) => code));
  if (sample) {
    assert.deepEqual(packages, ['DEMO001', 'DEMO002']);
    assert.equal(searchProducts('DEMO001', 'N02BE01')[0].ingredient, 'paratsetamool');
    assert.doesNotMatch(productResults('DEMO001', ''), /href=/);
    return;
  }
  assert.ok(packages.length >= 34000); // The live register updates in place.
  assert.equal(new Set(packages).size, packages.length);
  const [product] = searchProducts('1076161 PANADOL 500mg', 'N02BE01');
  assert.equal(product.ingredient, 'paratsetamool');
  assert.match(productResults('1076161', ''), /https:\/\/www\.ravimiregister\.ee\/Data\/SPC\/SPC_1076161\.pdf/);
  assert.equal(searchProducts('1076161', 'A02BC01').length, 0);
  assert.ok(all.some(item => item.link.startsWith('https://www.ema.europa.eu/') && spcUrl(item.link) === item.link));
  const missing = all.find(item => !item.link);
  assert.doesNotMatch(productResults(missing.packages[0][0], ''), /href=/);
  assert.equal(spcUrl('https://example.org/untrusted', '1234567'), '');
});
