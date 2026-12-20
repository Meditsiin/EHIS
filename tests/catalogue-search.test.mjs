import test from 'node:test';
import assert from 'node:assert/strict';
import { labOverview, linkedCatalogues, searchCatalogues } from '../server/ehr-catalogue-search.mjs';
import { seedConfig } from '../ehr/or-icu.js';
import { defaultOrderConfig, labOrderLabel, orderCatalogue, searchCatalogue, searchLabChoices } from '../ehr/orders.js';
import { seedAdminConfig } from '../ehr/admin.js';
import { tests, labIdForCode, draftOrder, orderGroups, panelForAnalyte, referenceOnlyLab, today, renalPair } from '../ehr/model.js';
import { sample, elhr } from '../ehr/catalogue-data.js';
import { installCatalogueApi, queueSearch, cancelSearch } from '../ehr/catalogue-client.js';
import { setImmediate } from 'node:timers/promises';
import { searchIcd10, suggestIcd10 } from '../ehr/icd10.js';
import { recordText, translate } from '../ehr/i18n.js';
import { findImagingStudies } from '../ehr/radiology.js';
import { labTestPrice } from '../ehr/billing.js';

const context = {
  orderConfig: () => defaultOrderConfig,
  workspace: () => ({ admin: { config: seedAdminConfig }, orIcu: { config: { services: [] } } }),
  fail: (status, message) => { throw Object.assign(new Error(message), { status }); },
};
const search = (kind, args = {}) => searchCatalogues({ kind, ...args }, context);

test('CVC insertion opens the theatre request and port insertion remains a radiology study', () => {
  const entries = orderCatalogue(defaultOrderConfig, seedConfig.services);
  const cvc = entries.find(entry => entry.id === 'surgery:cvc');
  assert.equal(cvc.group, 'Operation');
  assert.equal(entries.find(entry => entry.id === 'imaging:imaging-port-insertion').label, 'Implanted port insertion');
  for (const query of ['CVC', 'CVK', 'Central venous catheter insertion', 'tsentraalveenikateetri paigaldamine']) {
    assert.ok(searchCatalogue(entries, query).some(item => item.id === cvc.id));
    assert.ok(!searchCatalogue(entries, query).some(item => item.type === 'imaging'));
    const result = searchCatalogues({ kind: 'operation', query }, { ...context, workspace: () => ({ orIcu: { config: seedConfig } }) });
    assert.equal(result.rows[0].id, 'cvc');
    assert.ok(!result.rows[0].study);
  }
});

test('study shortcuts precede operation codes for routine procedures in both languages', () => {
  for (const [query, expected] of [['gastroscopy', 'service:services-gastroscopy'], ['koloskoopia', 'service:services-colonoscopy'],
    ['pleural tap', 'imaging:imaging-us-pleural'], ['pleurapunktsioon', 'imaging:imaging-us-pleural'], ['biopsia', 'imaging:imaging-ct-biopsy']]) {
    const entry = search('operation', { query, language: 'et' }).rows[0];
    assert.equal(entry?.id, expected, query);
    assert.equal(entry.study, true);
  }
  assert.equal(search('operation', { query: 'JEA10' }).rows[0].study, undefined);
});

test('reference headers have no rows and requests cannot lift the server page limits', () => {
  const { systems } = search('systems');
  assert.equal(systems.length, sample ? 6 : 103);
  for (const header of systems) {
    assert.ok(!Object.hasOwn(header, 'rows'));
    const result = search('reference', { system: header.key, limit: 1e6 });
    assert.equal(result.rows.length, Math.min(25, result.total));
    if (result.total > 25) {
      const next = search('reference', { system: header.key, page: 1 });
      assert.notEqual(result.rows[0][0], next.rows[0][0]);
    }
  }
  for (const [kind, cap] of Object.entries({ products: 12, orders: 40, tariff: 21, service: 21, lab: 40,
    imaging: 20, rfk: 21, ncsp: 21, operation: 21, rhk10: 21 })) {
    const { rows } = search(kind, { limit: 99999 });
    assert.ok(rows.length && rows.length <= cap, kind);
  }
  for (const request of [{ kind: 'reference', system: 'missing' }, { kind: 'snapshot' },
    { kind: 'orders', filter: 'services', group: 'CT', site: 'Chest' },
    { kind: 'orders', filter: 'radiology', group: 'CT', site: [] },
    { kind: 'orders', filter: 'radiology', site: 'Chest' },
    { kind: 'order-groups', filter: 'laboratory' }, { kind: 'orders', filter: 'services', group: [] },
    { kind: 'orders', filter: 'radiology', group: 'x'.repeat(161) }, { kind: 'orders', group: 'MRI' },
    { kind: 'orders', page: -1 }, { kind: 'orders', filter: 'missing' },
    { kind: 'orders', filter: 'radiology', modality: 'missing' }, { kind: 'rhk10', query: 'x'.repeat(161) }])
    assert.throws(() => searchCatalogues(request, context), { status: 400 });
});

test('picker pages are bounded and non-overlapping through the last match', () => {
  for (const kind of ['imaging', 'rhk10', 'ncsp', 'ncsp-primary', 'rfk', 'operation', 'tariff', 'service']) {
    const { total } = search(kind);
    const ids = new Set();
    const pages = Math.ceil(total / 20);
    for (const page of new Set([0, 1, pages - 1, pages].filter(page => page >= 0))) {
      const { rows } = search(kind, { page });
      assert.equal(rows.length, Math.max(0, Math.min(20, total - page * 20)), kind);
      for (const item of rows) {
        const id = item.id || item.code || item[0];
        assert.ok(id && !ids.has(id), kind + ' ' + id);
        ids.add(id);
      }
    }
  }
});

test('order sections filter the national catalogue before paging', () => {
  for (const [filter, type] of [['radiology', 'imaging'], ['services', 'service'], ['surgery', 'surgery'], ['endoscopy', 'service']]) {
    const { rows, total } = search('orders', { filter });
    assert.ok(total > 0, filter);
    assert.equal(rows.length, Math.min(total, 40));
    assert.ok(rows.every(item => item.type === type && item.detail), filter);
    if (total > 40) {
      const next = search('orders', { filter, page: 1 });
      assert.equal(next.total, total);
      assert.ok(next.rows.every(item => item.type === type && !rows.some(first => first.id === item.id)));
    }
  }
  const mri = search('orders', { filter: 'radiology', modality: 'MRI' });
  assert.ok(mri.total && mri.rows.every(item => item.modality === 'MRI'));
  const labs = search('orders', { filter: 'laboratory', query: 'egfr' });
  assert.deepEqual(labs.rows.map(item => item.id), ['lab:panel:creagfr']);
  assert.ok(search('orders', { query: '6301', filter: 'services' }).rows.some(item => item.id === 'service:tk-6301'));
  assert.ok(!search('orders', { query: '6301', filter: 'radiology' }).rows.some(item => item.id === 'service:tk-6301'));
});

test('anatomical groups cover each modality and filter before paging', () => {
  const filter = 'radiology';
  const { groups } = search('order-groups', { filter });
  for (const group of groups) {
    assert.equal(group.sites.reduce((sum, item) => sum + item.count, 0), group.count);
    assert.ok(group.sites.every(item => item.site && item.count > 0));
  }
  const ct = groups.find(item => item.label === 'CT');
  for (const site of sample ? ['Head and neck'] : ['Head and neck', 'Chest']) {
    const { rows, total } = search('orders', { filter, group: 'CT', site });
    assert.equal(total, ct.sites.find(item => item.site === site).count);
    assert.ok(rows.length && rows.every(item => item.site === site && item.modality === 'CT' && item.detail.site === site));
  }
  assert.equal(search('orders', { filter, group: 'CT', site: 'not a site' }).total, 0);
});

test('browse groups partition each order section and paginate independently', () => {
  for (const filter of ['radiology', 'services', 'endoscopy', 'surgery']) {
    const { groups } = search('order-groups', { filter });
    assert.equal(groups.reduce((sum, group) => sum + group.count, 0), search('orders', { filter }).total);
    assert.equal(new Set(groups.map(group => group.label)).size, groups.length);
    const largest = groups.toSorted((a, b) => b.count - a.count)[0];
    const params = { filter, group: largest.label };
    const { total, rows } = search('orders', params);
    assert.equal(total, largest.count);
    assert.equal(rows.length, Math.min(40, total));
    if (total > 40) {
      const next = search('orders', { ...params, page: 1 });
      assert.equal(next.total, total);
      assert.ok(next.rows.every(item => !rows.some(first => first.id === item.id)));
    }
  }
  const mri = search('orders', { filter: 'radiology', group: 'MRI' });
  assert.ok(mri.total && mri.rows.every(item => item.modality === 'MRI'));
  assert.equal(search('orders', { filter: 'endoscopy', group: 'MRI' }).total, 0);
  assert.ok(search('orders', { filter: 'endoscopy', group: 'Gastrointestinal endoscopy' }).rows.some(item => item.id === 'service:tk-7551'));
});

test('server search preserves registry links, order details, and local diagnosis rules', () => {
  const { rows } = search('products', { filter: 'N02BE01', query: sample ? 'DEMO001' : '1076161' });
  assert.equal(rows[0].ingredient, 'paratsetamool');
  assert.ok(!Object.hasOwn(rows[0], 'text'));
  // The formulary offers the register only for these codes.
  const { codes } = search('product-codes');
  assert.ok(codes.includes('N02BE01') && new Set(codes).size === codes.length);
  assert.ok(codes.every(code => search('products', { filter: code }).total > 0));
  assert.equal(search('orders', { query: '6301' }).rows.find(row => row.id === 'service:tk-6301').detail.id, 'tk-6301');
  assert.equal(search('rhk10', { query: 'a009' }).rows[0].code, 'A00.9');
  assert.ok(search('lab', { query: '718-7' }).rows.includes('panel:fbc'));
  assert.equal(search('ncsp-primary', { query: 'ZCG50' }).rows.length, 0);
});

test('reloading the workspace resolves only linked identifiers and deduplicates them', () => {
  const visible = linkedCatalogues({
    records: [{ diagnoses: [{ code: 'A00.9' }, { code: 'A00.9' }], specialties: [{ values: { rfk: ['d450'] } }] }],
    serviceOrders: [{ serviceId: 'tk-6301' }], imagingOrders: [{ studyId: 'tehik-MPG.AI.DG.JD' }],
    orIcu: { operations: [{ note: { primary: 'JKA21', secondary: ['ZCG50'] } }] },
  });
  assert.deepEqual(visible.rhk10.map(item => item.code), ['A00.9']);
  assert.deepEqual(visible.rfk.map(item => item[0]), ['d450']);
  assert.deepEqual(visible.ncsp.map(item => item[0]), ['JKA21', 'ZCG50']);
  assert.deepEqual(visible.service.map(item => item.id), ['tk-6301']);
  assert.equal(visible.imaging.length, 1);
  assert.deepEqual(linkedCatalogues({ records: [] }), { sample });
});

test('the default picker carries at most one page of complete small in-house groups with current prices', () => {
  const { groups, total, small } = labOverview(seedAdminConfig);
  const labRoute = 'in-house';
  assert.deepEqual({ groups, total }, search('lab-groups', { labRoute }));
  assert.ok(small.coagulation);
  assert.ok(Object.values(small).reduce((sum, group) => sum + group.rows.length, 0) <= 40);
  for (const [filter, group] of Object.entries(small)) {
    assert.ok(group.total <= 8 && group.total === group.rows.length);
    assert.deepEqual({ ...group, groups }, search('lab-browse', { labRoute, filter }));
  }
});

test('lab routing partitions every page before limiting results and keeps the configured forms in-house', () => {
  for (const kind of ['lab-browse', 'lab']) {
    const listed = search(kind), inside = search(kind, { labRoute: 'in-house' }), outside = search(kind, { labRoute: 'external' });
    assert.equal(inside.total + outside.total, listed.total);
    assert.ok(inside.total > 0);
    assert.equal(outside.total > 0, !sample);
    for (const labRoute of ['in-house', 'external']) {
      const expected = labRoute === 'external' ? outside : inside;
      if (kind === 'lab-browse') {
        assert.equal(expected.groups.reduce((n, group) => n + group.count, 0), expected.total);
        assert.deepEqual(search('lab-groups', { labRoute }), { total: expected.total, groups: expected.groups });
      }
      const ids = new Set();
      for (let page = 0; page < Math.ceil(expected.total / 40); page++) {
        for (const id of search(kind, { labRoute, page }).rows) {
          assert.equal(id.startsWith('elhr-'), labRoute === 'external', id);
          ids.add(id);
        }
      }
      assert.equal(ids.size, expected.total);
    }
  }
  for (const query of ['ANA', 'ANCA', 'CBC', 'eGFR']) {
    assert.ok(search('lab', { query, labRoute: 'in-house' }).total > 0);
    const external = search('lab', { query, labRoute: 'external' });
    assert.ok(external.rows.every(id => id.startsWith('elhr-')));
    assert.deepEqual(external.local, []);
  }
  assert.throws(() => search('lab', { labRoute: 'invalid' }), { status: 400 });
});

test('lab pages cover each orderable ELHR entry once and keep the raw reference intact', () => {
  const expected = [...orderGroups.map(panel => 'panel:' + panel.id), ...elhr.rows.map(([code]) => labIdForCode(code))
    .filter(id => !panelForAnalyte(id) && !referenceOnlyLab(id))];
  assert.equal(search('reference', { system: 'elhr' }).total, elhr.rows.length);
  for (const kind of ['lab', 'lab-browse']) {
    const ids = [];
    for (let page = 0; ids.length < expected.length; page++) {
      const result = search(kind, { page, system: 'elhr' });
      assert.equal(result.total, expected.length);
      assert.ok(result.rows.length > 0 && result.rows.length <= 40);
      assert.deepEqual(result.details.map((row, i) => row ? labIdForCode(row[0]) : result.rows[i]), result.rows);
      ids.push(...result.rows);
    }
    assert.equal(new Set(ids).size, expected.length);
    assert.deepEqual(ids.sort(), [...expected].sort());
  }
  const browse = search('lab-browse');
  // Local microbiology tests have no ELHR code, so full mode browses them on top of the ELHR rows.
  const micro = Object.values(tests).filter(item => item.micro && !expected.includes(item.id)).length;
  assert.equal(browse.total, sample ? browse.total : expected.length + micro);
  assert.ok(search('lab-browse', { filter: 'microbiology' }).rows.includes('culture'));
  for (const query of ['Hb', 'WBC', 'CBC', '718-7']) {
    const { rows, local } = search('lab', { query });
    assert.deepEqual([...rows, ...local], ['panel:fbc', 'panel:fbcdiff', 'panel:fbcdiffret']);
    assert.deepEqual(search('orders', { query }).rows.filter(row => row.type === 'laboratory').map(row => row.id), rows.map(id => 'lab:' + id));
  }
  assert.deepEqual(search('lab', { query: 'eGFR' }).rows, ['panel:creagfr']);
  assert.deepEqual(search('orders', { query: 'egfr' }).rows.filter(row => row.type === 'laboratory').map(row => row.id), ['lab:panel:creagfr']);
  if (!sample) {
    assert.ok(search('lab', { query: 'creatinine' }).rows.includes('elhr-14683-7'));
    assert.equal(search('lab', { query: '1743-4' }).rows[0], 'alt');
    assert.throws(() => draftOrder({ testIds: ['elhr-33914-3'], timing: 'now', priority: 'routine' }));
  }
  for (const id of expected.filter(id => !id.startsWith('panel:'))) {
    assert.ok(tests[id], id);
    assert.deepEqual(draftOrder({ testIds: [id], timing: 'now', priority: 'routine' }).testIds, [id]);
  }
  for (const [query, id] of [['ANA', 'ana'], ['ANCA', 'anca'], ['Tuumavastased', 'ana'], ['17355-9', 'anca']]) {
    const result = search('lab', { query });
    assert.equal([...result.local, ...result.rows].filter(match => match === id).length, 1, query);
  }
  for (const id of ['ana', 'anca']) {
    assert.equal(search('lab', { query: id }).rows[0], id);
    assert.ok(search('orders', { query: id }).rows.some(item => item.id === 'lab:test:' + id));
  }
  assert.throws(() => draftOrder({ testIds: ['elhr-0000000-0'], timing: 'now', priority: 'routine' }));
  if (!sample) {
    for (const code of ['48404-8', 'ELHR-4897']) {
      const id = labIdForCode(code);
      assert.equal(search('lab', { query: code }).rows[0], id);
      const entry = search('orders', { query: code }).rows.find(row => row.id === 'lab:test:' + id);
      assert.deepEqual(entry.open.testIds, [id]);
      assert.equal(entry.detail[0], code);
      assert.deepEqual(linkedCatalogues({ orders: [entry.open] }).laboratory, [entry.detail]);
    }
  }
});

test('a late response cannot overwrite a newer query or reopen a closed picker', async () => {
  const field = { isConnected: true }, seen = [];
  let started;
  installCatalogueApi((path, body, method, headers, format, signal) =>
    new Promise(resolve => started({ resolve, signal })));
  function start(query) {
    const ready = new Promise(resolve => { started = resolve; });
    queueSearch(field, { kind: 'rhk10', query }, result => seen.push(result), undefined, 0);
    return ready;
  }
  const first = await start('a'), second = await start('a009');
  assert.equal(first.signal.aborted, true);
  second.resolve('current');
  first.resolve('stale');
  await setImmediate();
  const third = await start('another');
  cancelSearch(field);
  third.resolve('closed');
  await setImmediate();
  assert.deepEqual(seen, ['current']);
});

test('a pending search resumes only on return to its own catalogue card', async () => {
  const body = new EventTarget(), seen = [];
  const field = { isConnected: true, closest: () => body };
  let resolveSearch;
  const started = new Promise(ready => installCatalogueApi(() => new Promise(resolve => {
    resolveSearch = resolve;
    ready();
  })));
  queueSearch(field, { kind: 'orders', query: 'demo' }, result => seen.push(result), undefined, 0);
  await started;
  field.isConnected = false;
  resolveSearch('matches');
  await setImmediate();
  assert.deepEqual(seen, []);
  field.isConnected = true;
  body.dispatchEvent(new Event('dialogrestore'));
  body.dispatchEvent(new Event('dialogrestore'));
  assert.deepEqual(seen, ['matches']);
});

test('order search ranks exact labels, then labels starting with the query, then catalogue order', () => {
  const entries = ['söögitoru röntgen', 'rindkere röntgen imikul', 'roiete röntgen rindkere', 'Rindkere röntgen', 'rindkere KT'].map((label, index) => ({ id: 'x' + index, type: 'imaging', specialty: 'Radiology', group: 'X-ray', label }));
  assert.deepEqual(searchCatalogue(entries, 'rindkere röntgen').map(item => item.label), ['Rindkere röntgen', 'rindkere röntgen imikul', 'roiete röntgen rindkere']);
  assert.deepEqual(searchCatalogue(entries, '  RINDKERE ').map(item => item.label), ['rindkere röntgen imikul', 'Rindkere röntgen', 'rindkere KT', 'roiete röntgen rindkere']);
  assert.deepEqual(searchCatalogue(entries, '   ').map(item => item.id), entries.map(item => item.id));
});

test('the words clinicians use find orders and injury codes in both languages', () => {
  const et = value => translate('et', value), catalogue = orderCatalogue(defaultOrderConfig, seedConfig.services);
  const ids = query => searchCatalogue(catalogue, query, et).map(item => item.id);
  for (const [query, id] of [['traumaprotokoll', 'imaging:imaging-ct-trauma'], ['MTP', 'blood:mtp'], ['massiivne transfusioon', 'blood:mtp'], ['pleuradreen', 'surgery:chest-drain'],
    ['group & screen', 'lab:test:groupscreen'], ['Coombs', 'lab:test:cordgroup'], ['veregaas', 'lab:panel:gas'], ['kerge dieet', 'nursing:diet'], ['dreeni eemaldamine', 'nursing:device-removal'],
    ['jälgimine', 'nursing:observation'], ['1:1', 'nursing:observation'], ['ohjeldamine', 'nursing:restraint'], ['tahtevastane ravi', 'legal:involuntary'], ['suitsiidirisk', 'nursing:safety-plan'], ['CIWA', 'nursing:recurring-assessment'],
    ['väljaluba', 'nursing:leave'], ['sõltuvusravi', 'consultation:external:addiction-service'], ['saatekiri sõltuvusravi', 'consultation:external:addiction-service']]) assert.ok(ids(query).includes(id), `${query} → ${id}`);
  assert.ok(!ids('crossmatch').includes('blood:mtp'), 'a crossmatch search still opens the blood order');
  assert.ok(searchCatalogue(catalogue, 'EKG').some(entry => entry.label === 'ECG'));
  assert.ok(search('lab', { query: 'verekultuur', labRoute: 'in-house' }).local.includes('bloodculture'));
  for (const [query, code] of [['pneumotooraks', 'S27.0'], ['ribimurd', 'S22.4'], ['spleen', 'S36.0']]) assert.ok(searchIcd10(query, Infinity).some(item => item.code === code), query);
  assert.deepEqual(suggestIcd10('Spleen palpable. No pneumothorax.').filter(item => item.code.startsWith('S')), [], 'whole phrases only');
});

test('lab search and browsing show the current billing price', () => {
  const renal = search('lab-browse', { filter: 'renal' });
  for (const [test, id] of [['creatinine', 'panel:creagfr'], ['sodium', 'sodium']]) {
    const price = labTestPrice(test, seedAdminConfig, today());
    assert.ok(price > 0);
    assert.deepEqual([search('lab', { query: test }).prices[id], renal.prices[id]], [price, price]);
  }
});

test('serum creatinine is identifiable in either language and ranks above urine tests', () => {
  for (const [language, queries] of [['et', ['kreatiniin', 'seerumi kreatiniin', 'kreatiniin plasmas']], ['en', ['creatinine', 'serum creatinine', 'S-Crea']]]) {
    for (const query of queries) {
      assert.equal(search('lab', { query, language }).rows[0], 'panel:creagfr', query);
      assert.equal(search('orders', { query, language, filter: 'laboratory' }).rows[0].id, 'lab:panel:creagfr', query);
    }
  }
  assert.equal(searchLabChoices([tests.upcr, renalPair], 'kreatiniin')[0], renalPair);
  assert.ok(!search('lab', { query: 'uriini kreatiniin' }).rows.includes('panel:creagfr'));
  assert.ok(!search('lab', { query: 'kreatiniin', labRoute: 'external' }).rows.includes('panel:creagfr'));
  assert.match(labOrderLabel(renalPair), /serum\/plasma/);
  assert.match(recordText(labOrderLabel(renalPair), 'et'), /seerumis\/plasmas/);
  assert.deepEqual(draftOrder({ panelId: renalPair.id, timing: 'now', priority: 'routine' }).testIds, ['creatinine', 'egfr']);
});

test('critical analyte searches rank exact names and expose lactate in the blood-gas package', () => {
  const searchInHouse = query => search('lab', { query, language: 'et', labRoute: 'in-house' });
  const lactate = searchInHouse('laktaat');
  assert.equal(lactate.rows[0], 'panel:gas');
  assert.equal(search('orders', { query: 'laktaat', language: 'et', filter: 'laboratory' }).rows[0].id, sample ? 'lab:test:lactate' : 'lab:panel:gas');
  assert.ok(draftOrder({ panelId: 'gas', timing: 'now', priority: 'routine' }).testIds.includes('lactate'));
  assert.equal(searchLabChoices([tests.ldh, tests.lactate], 'laktaat')[0].id, 'lactate');
  for (const [query, id] of [['troponiin', 'troponin'], ['kaalium', 'potassium']]) {
    const result = searchInHouse(query);
    assert.ok([...result.rows, ...result.local].includes(id), query);
  }
});

test('full catalogues: the national chest X-ray ranks first and the whole-body trauma CT is found by ward names', { skip: sample && 'sample catalogues' }, () => {
  const all = orderCatalogue(defaultOrderConfig);
  assert.match(searchCatalogue(all, 'rindkere röntgen')[0].label, /^rindkere röntgen · MJJ\.DY\.GG\.DG/);
  for (const term of ['traumaprotokoll', 'polütrauma', 'whole body']) assert.ok(findImagingStudies(defaultOrderConfig, term).some(study => study.id === 'tehik-MPG.YY.AA.DD'), term);
});
