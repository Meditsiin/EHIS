import test from 'node:test';
import assert from 'node:assert/strict';
import { sample, tariffLinks } from '../ehr/catalogue-data.js';
import { nationalImaging, nationalTariffs } from '../ehr/demo-catalogues.js';
import { seedAdminConfig as config } from '../ehr/admin.js';
import { panels } from '../ehr/model.js';
import { servicesFor, seedConfig } from '../ehr/or-icu.js';
import { serviceRows, ruleFindings, blocking } from '../ehr/billing.js';
import { linkedCatalogues } from '../server/ehr-catalogue-search.mjs';
import { buildTariffLinks } from '../server/ehr-tariff-links.mjs';
import { privateCatalogue } from '../server/ehr-private-catalogues.mjs';

const time = '2026-12-04T10:30:00+02:00', patientId = 'DEMO-2048', encounterId = 'current';
const record = { patient: { id: patientId }, medications: [], events: [],
  encounters: [{ id: encounterId, status: 'Completed', start: time, type: 'Outpatient', labOnly: true }] };
const order = (testIds, extra) => ({ id: 'one', patientId, encounterId, testIds, scheduledAt: time, ...extra });
const event = (id, fields) => ({ id, patientId, encounterId, type: 'imaging', status: 'Done', time, label: id, ...fields });
const charges = ({ events = [], ...extra }) => serviceRows({ ...record, events }, encounterId, { config, ...extra });
const fees = input => charges(input).map(row => row.codes.join());
const full = { skip: sample };
const hasProvider = !sample && privateCatalogue('ehis-lab-tariffs.json') !== undefined;
const provider = { skip: !hasProvider };

test('only optional provider data links an otherwise unmapped assay to a laboratory fee', () => {
  const data = { elhr: { rows: [['ELHR-999999']] }, exams: [], ncsp: { rows: [] },
    tariffs: [['99999', 'Test', 1, 'LABORATOORSED UURINGUD'], ['99998', 'Test', 1, 'OPERATSIOONID']] };
  const key = 'lab:ELHR-999999';
  assert.equal(buildTariffLinks(data, {}).get(key), null);
  assert.equal(buildTariffLinks(data, { '99999': 'ELHR-999999' }).get(key), 'tk-99999');
  for (const bad of [null, [], { '99998': 'ELHR-999999' }, { '99999': 'invalid' }, { '99999': '123-4 123-4' }])
    assert.throws(() => buildTariffLinks(data, bad), /ehis-lab-tariffs/);
});

test('a chest drain, ordered or done as an operation, links to the national drain tariff', () => {
  const data = { elhr: { rows: [] }, exams: [], ncsp: { rows: [['GAA10', 'Pleural drain'], ['JMA10', 'Splenectomy'], ['NEJ29', 'Pelvic external fixation'], ['JMA20', 'Other']] },
    tariffs: [['7745', 'Pleuraõõne püsidrenaaži rajamine', 129.91, 'UURINGUD JA PROTSEDUURID'], ['7133', 'Demo', 1, 'UURINGUD JA PROTSEDUURID'],
      ['0J2112', 'Demo splenectomy', 1, 'OPERATSIOONID'], ['0N2132', 'Demo fixation', 1, 'OPERATSIOONID']] };
  const links = buildTariffLinks(data, {});
  assert.equal(links.get('ncsp:GAA10'), 'tk-7745');
  assert.equal(links.get('procedure:services-chest-drain'), 'tk-7745');
  // The trauma templates' splenectomy and pelvic fixation have explicit operation pairs; other codes stay unlinked.
  assert.equal(links.get('ncsp:JMA10'), 'tk-0J2112');
  assert.equal(links.get('ncsp:NEJ29'), 'tk-0N2132');
  assert.equal(links.get('ncsp:JMA20'), null);
  assert.equal(buildTariffLinks({ ...data, tariffs: data.tariffs.slice(0, 2) }, {}).get('ncsp:JMA10'), null);
  // Without the national row the link stays empty for the coder rather than guessed.
  assert.equal(buildTariffLinks({ ...data, tariffs: [] }, {}).get('ncsp:GAA10'), null);
});

test('in-house poisoning tests and serum hCG link to their laboratory fees', () => {
  const lab = fee => [fee, 'Demo', 1, 'LABORATOORSED UURINGUD'];
  const links = buildTariffLinks({ elhr: { rows: [] }, exams: [], ncsp: { rows: [] }, tariffs: [lab('66144'), lab('66142'), lab('66706')] }, {});
  // Paracetamol and salicylate share the drug-level fee; ethanol has its own; hCG is a hormone immunoassay.
  assert.deepEqual(['3298-7', '4024-6', '5643-2', '19080-1'].map(code => links.get('lab:' + code)), ['tk-66144', 'tk-66144', 'tk-66142', 'tk-66706']);
});

test('sample prices remain local, and all loaded links resolve to the right type of tariff', () => {
  if (sample) {
    assert.equal(tariffLinks.size, 0);
    assert.deepEqual(fees({ orders: [order(['crp'])] }), ['66111']);
    return;
  }
  for (const [key, id] of tariffLinks) {
    if (!id) continue;
    const type = key === 'ncsp:GAA10' ? 'Procedure' : { lab: 'Lab test', imaging: 'Imaging', procedure: 'Procedure', ncsp: 'Operation' }[key.split(':')[0]];
    assert.equal(nationalTariffs.get(id)?.kind, type, key);
  }
  assert.deepEqual(['ncsp:JMA10', 'ncsp:NEJ29'].map(key => tariffLinks.get(key)), ['tk-0J2112', 'tk-0N2132']);
  if (hasProvider) assert.ok([...tariffLinks].filter(([key, id]) => key.startsWith('lab:') && id).length >= 700);
  else {
    const [row] = charges({ orders: [order(['crp'])] });
    assert.equal(row.tariffReview, true);
    assert.equal(row.amount, 0);
    assert.equal(blocking(ruleFindings([row], config.rules), 'Block invoice').length, 1);
  }
});

test('lab billing groups complete counts, preserves distinct assays and excludes calculated eGFR', provider, () => {
  const tests = panels.find(item => item.id === 'fbcdiff').testIds;
  assert.deepEqual(fees({ orders: [order([...tests, 'ret', 'retpct'])] }), ['66202', '66203']);
  const orders = [order([...tests, 'crp', 'sodium', 'potassium', 'creatinine', 'egfr'])];
  assert.deepEqual(fees({ orders }), ['66202', '66112', '66107', '66107', '66102']);
  assert.deepEqual(fees({ orders: [order(['elhr-ELHR-4493', 'elhr-ELHR-3174'])] }), ['66712', '66712']);
  assert.deepEqual(fees({ orders: [order(['crp'], { status: 'cancelled' })] }), []);
  const [unmapped] = charges({ orders: [order(['ana'])] });
  assert.equal(unmapped.tariffReview, true, 'An unspecified assay cannot inherit a specific IIF panel fee');
  assert.equal(unmapped.amount, 0);
  assert.equal(blocking(ruleFindings([unmapped], config.rules), 'Block invoice').length, 1);
});

test('clinical date, local rates, sponsor pricing, recoding and voiding take precedence', provider, () => {
  const orders = [order(['crp'])], [row] = charges({ orders });
  assert.equal(row.amount, nationalTariffs.get('tk-66112').price);
  assert.deepEqual(fees({ orders: [order(['alt', 'ast', 'albumin', 'ldh', 'inr', 'fibrinogen'])] }),
    ['66106', '66106', '66100', '66106', '66302', '66303']);
  const staffUpdates = [{ id: 'order:' + patientId + ':one', role: 'laboratory', collectedAt: '2026-12-05T05:30:00Z' }];
  assert.equal(charges({ orders, staffUpdates })[0].date, '2026-12-05');
  assert.equal(row.label, 'C-reactive protein');
  assert.deepEqual(fees({ orders: [order(['crp'], { scheduledAt: '2024-01-01T10:00:00Z' })] }), ['']);
  assert.deepEqual(fees({ orders: [order(['crp'], { studyId: 'DEMO' })] }), ['66111']);
  const custom = config.services.map(item => item.id === 'lab-crp' ? { ...item, codes: 'LOCAL' } : item);
  assert.deepEqual(fees({ orders, config: { services: custom } }), ['LOCAL']);
  const stored = [{ id: row.id, origin: 'override', recodedServiceId: 'tk-66101', status: 'Active' }];
  assert.deepEqual(fees({ orders, stored }), ['66101']);
  assert.equal(charges({ orders, stored: [{ ...stored[0], status: 'Voided' }] })[0].status, 'Voided');
});

test('imaging uses the protocol, view count and scanner field, leaving incomplete exams for review', full, () => {
  const study = alias => [...nationalImaging.values()].find(item => item.alias === alias).id;
  const xr = { studyId: study('RG_RK'), modality: 'Radiograph' };
  const mr = { studyId: study('MT_PEAAJU'), modality: 'MRI', acquisitionCount: 5 };
  const events = [
    event('ct', { studyId: study('KT_PEAAJU') }), event('us', { studyId: study('UH_KILPNAARE') }),
    event('xr1', { ...xr, acquisitionCount: 1 }), event('xr2', { ...xr, acquisitionCount: 2 }), event('xr?', xr),
    event('mr1', { ...mr, fieldStrength: '1.5 T' }), event('mr2', { ...mr, fieldStrength: '3 T' }), event('mr?', mr),
    event('local', { studyId: 'imaging-ct', region: 'chest', contrast: false, modality: 'CT' }),
    event('waiting', { ...xr, status: 'Ordered' }),
  ];
  assert.deepEqual(fees({ events }), ['7991', '7950', '7903', '7904', '', '79201', '79251', '', '7975']);
  assert.equal(charges({ events }).filter(item => item.tariffReview).length, 2);
});

test('completed procedures, NCSP notes and direct tariff orders charge once and restore only visible links', full, () => {
  const events = [event('ecg', { type: 'procedure', serviceId: 'services-seed-1' }),
    event('scope', { type: 'procedure', serviceId: 'tk-7551', tariffId: 'tk-7551' })];
  const op = { patientId, encounterId, status: 'Completed', completedAt: time, id: 'operation',
    ncsp: 'JEA00', label: 'Appendix', serviceId: 'ncsp-JEA00', note: { primary: 'JEA01', secondary: ['JAB30', 'JAB30', 'ZCG50'] } };
  op.services = servicesFor(op, 'Operation completed', { ...seedConfig, codes: [] }, time);
  assert.deepEqual(servicesFor(op, 'Operation completed', seedConfig, time), op.services);
  const operations = [op, { ...op, id: 'review', services: [], ncsp: 'JEA10', note: null }];
  assert.deepEqual(fees({ events, operations }), ['6361', '7551', '0J2211', '0J2115', '']);
  const visible = linkedCatalogues({ records: [{ ...record, events }], orIcu: { operations }, orders: [order(['crp'])],
    billing: { stored: [{ recodedServiceId: 'tk-66101' }] } });
  assert.deepEqual(visible.tariff.map(item => item.codes).sort(), ['0J2115', '0J2211', '6361', '66101', ...(hasProvider ? ['66112'] : []), '7551']);
  assert.equal(new Map(visible.tariffLinks).get('ncsp:JEA10'), null);
});
