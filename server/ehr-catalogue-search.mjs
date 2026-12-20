import { operationCodes } from '../ehr/or-icu.js';
import { labBillingItems, labTestPrice, eventTariffKey, unlinkedOperations } from '../ehr/billing.js';
import { rhk, ncsp, rfk, atc, elhr, labDomains, other, tariffs, sample, tariffLinks } from '../ehr/catalogue-data.js';
import { foldTerm, searchRows } from '../ehr/reference-search.js';
import { searchProducts } from '../ehr/product-register.js';
import { searchIcd10, findIcd10, validIcd10 } from '../ehr/icd10.js';
import { searchRfk } from '../ehr/specialties.js';
import { searchProcedures } from '../ehr/procedure-codes.js';
import { nationalTariffs, nationalServices, nationalImaging, nationalOperations } from '../ehr/demo-catalogues.js';
import { orderCatalogue, orderSection, cvcTerms, orderBrowseGroup, studyCatalogue, searchCatalogue, isProcedureStudy, searchLabChoices, panelQuery } from '../ehr/orders.js';
import { findImagingStudies, imagingModalities } from '../ehr/radiology.js';
import { recordText } from '../ehr/i18n.js';
import { activeOn, codeOn } from '../ehr/admin.js';
import { tests, configuredTests, labGroupLabels, labIdForCode, labRouteFor, referenceOnlyLab, catalogueTest, panelForAnalyte, orderGroups, labPackages, getDemoNow, tallinnDate } from '../ehr/model.js';
import { textMatches } from '../ehr/search.js';

const prices = { key: 'toru', title: 'Tervisekassa · teenuste piirhinnad', version: sample ? 'Demo' : '2026-12-12',
  source: 'https://tervisekassa.ee/sites/default/files/toru_2026jul_1.xlsx',
  rows: tariffs.map(([code, name, price, group, from, to]) => [code, name, '', [group, price.toFixed(2) + ' €', from + ' – ' + to].join(' · ')]) };
const sources = [rhk, ncsp, rfk, atc, elhr, ...other, prices];
const systems = sources.map(({ rows, ...header }) => header);
const byCode = rows => new Map(rows.map(row => [row[0], row]));
const labs = byCode(elhr.rows);
// Keep the raw reference browser complete. The order picker folds result-only
// components and duplicate ELHR panels into the structured blood counts.
// eGFR equations are reference terms, not separate orderable assays. Retain
// other specimens (e.g. urine creatinine) and unrelated EGFR gene studies.
const orderableLabs = elhr.rows.filter(([code]) => {
  const id = labIdForCode(code);
  return !panelForAnalyte(id) && !referenceOnlyLab(id);
});
// ELHR Valdkond codes are for browsing only. Never change a test's specimen
// or ordering rules based on the section it appears in.
const domainGroups = {
  HE: 'blood', HAT: 'gas', EL: 'renal', KAR: 'cardiac', KE: 'chemistry', HÜ: 'coagulation',
  IHE: 'bloodBank', U: 'urine', CSF: 'fluid', TDM: 'drug', TOX: 'toxicology', IM: 'hormones',
  TU: 'oncology', ANE: 'anaemia', BM: 'marrow', LEU: 'marrow', IMS: 'immunology', AU: 'immunology',
  AL: 'immunology', HLA: 'immunology', VIR: 'microbiology', MB: 'microbiology', AB: 'microbiology',
  MÜ: 'microbiology', ST: 'stool', BoF: 'fluid', AN: 'andrology', AV: 'metabolism', POR: 'metabolism',
  KR: 'genetics', PH: 'genetics', FG: 'pharmacogenetics', SV: 'screening', PAT: 'pathology',
  SP: 'supplementary', Vta: 'supplementary', TD: 'supplementary',
};
const browseLabels = {
  ...labGroupLabels, blood: 'Haematology', chemistry: 'Clinical chemistry', bloodBank: 'Blood bank',
  urine: 'Urine', toxicology: 'Toxicology', oncology: 'Oncology', anaemia: 'Anaemia studies',
  marrow: 'Bone marrow and haematological malignancies', stool: 'Stool', andrology: 'Andrology',
  metabolism: 'Metabolic disorders', genetics: 'Genetics', pharmacogenetics: 'Pharmacogenetics',
  screening: 'Screening', supplementary: 'Additional ELHR entries', elhr: 'ELHR',
};
function labIndex(includeLocal) {
  const entries = new Map();
  for (const panel of orderGroups) entries.set('panel:' + panel.id, { group: tests[panel.testIds[0]].group });
  // Promote the familiar configured names in All tests. In full mode the
  // registry determines what is available, even for configured tests.
  if (includeLocal) {
    const available = new Set(orderableLabs.map(([code]) => labIdForCode(code)));
    for (const { id, group } of Object.values(configuredTests)) {
      if (!panelForAnalyte(id) && (sample || available.has(id) || configuredTests[id].micro)) entries.set(id, { group });
    }
  }
  for (const row of orderableLabs) {
    const id = labIdForCode(row[0]);
    if (!entries.has(id)) entries.set(id, {
      group: configuredTests[id]?.group || domainGroups[labDomains[row[0]]] || 'elhr', row,
    });
  }
  const rows = [...entries].map(([id, entry]) => ({ id, ...entry }));
  return new Map(['', 'in-house', 'external'].map(route =>
    [route, groupedLabs(route ? rows.filter(item => labRouteFor(item.id) === route) : rows)]));
}
function groupedLabs(rows) {
  const byGroup = Map.groupBy(rows, item => item.group);
  const groups = Object.entries(browseLabels).filter(([id]) => byGroup.has(id))
    .map(([id, label]) => ({ id, label, count: byGroup.get(id).length }));
  return { groups, byGroup, all: groups.flatMap(({ id }) => byGroup.get(id)) };
}
const registryLabs = labIndex(false), allLabs = labIndex(true);
const searchableLabPanels = [...orderGroups, labPackages.find(panel => panel.id === 'gas')];
function pricesFor(ids, config, today) {
  if (!config) return {};
  return Object.fromEntries(ids.map(id => [id, labTestPrice(id, config, today)]).filter(([, price]) => price != null));
}
function labPage(rows, total, prices) {
  return { total, rows: rows.map(item => item.id), details: rows.map(item => item.row || null),
    rowGroups: rows.map(item => item.group), prices };
}
// One page's worth of small, complete groups for the default picker. Keep
// larger groups, national browsing and searches on the paged endpoint.
export function labOverview(config) {
  const index = allLabs.get('in-house'), day = tallinnDate(getDemoNow());
  const small = {};
  let remaining = 40;
  for (const { id, count } of index.groups.toSorted((a, b) => a.count - b.count)) {
    if (count > 8 || count > remaining) break;
    const rows = index.byGroup.get(id);
    small[id] = labPage(rows, count, pricesFor(rows.map(row => row.id), config, day));
    remaining -= count;
  }
  return { groups: index.groups, total: index.all.length, small, day };
}
// Short test names such as ANA can also occur inside hundreds of unrelated names.
function labRows(query) {
  const term = foldTerm(query.trim());
  if (!term) return orderableLabs;
  if (panelQuery(term)) return [];
  const rows = searchRows(orderableLabs, query, orderableLabs.length);
  const preferred = [], rest = [];
  for (const row of rows) {
    const test = configuredTests[labIdForCode(row[0])];
    const exact = row[0].toLowerCase() === term || test && (test.id === term || foldTerm(test.shortLabel) === term);
    (exact ? preferred : rest).push(row);
  }
  return [...preferred, ...rest];
}
const procedures = byCode(ncsp.rows), categories = byCode(rfk.rows);
const details = { service: nationalServices, imaging: nationalImaging, surgery: nationalOperations, tariff: nationalTariffs };
const match = (query, ...values) => textMatches(values.filter(Boolean).map(foldTerm), foldTerm(query));
const pageOf = (matches, page, size) => ({ total: matches.length, rows: matches.slice(page * size, (page + 1) * size) });

// The request never controls the result limit or chooses arbitrary object fields.
export function searchCatalogues(input, { workspace, publishedCatalogue, theatreConfig, orderConfig, fail }) {
  const { kind, query = '', system = '', page = 0, filter = '', modality = 'all', hospital = '', labRoute = '', language, date } = input || {};
  if (![kind, query, system, filter, modality, hospital].every(s => typeof s === 'string' && s.length <= 160)
    || !['', 'in-house', 'external'].includes(labRoute)
    || !Number.isSafeInteger(page) || page < 0 || page > 100000 || (date != null && !/^\d{4}-\d\d-\d\d$/.test(date)))
    fail(400, 'Invalid catalogue query.');
  const today = tallinnDate(getDemoNow());
  // Each test's billed price today, shown as order metadata (SIM14 decision 2).
  const published = key => publishedCatalogue ? publishedCatalogue(key) : workspace?.().admin?.config?.[key];
  const operations = () => theatreConfig ? theatreConfig().services : workspace().orIcu.config.services;
  const labPrices = ids => {
    const services = ids.length && published('services');
    return services ? pricesFor(ids, { services }, today) : {};
  };
  switch (kind) {
    case 'systems': return { systems, sample };
    case 'reference': {
      const source = sources.find(item => item.key === system);
      if (!source) fail(400, 'Unknown code system.');
      return pageOf(query.trim() ? searchRows(source.rows, query, source.rows.length) : source.rows, page, 25);
    }
    case 'products': {
      const result = pageOf(searchProducts(query, filter), page, 12);
      return { sample, total: result.total, rows: result.rows.map(({ text, ...product }) => product) };
    }
    case 'product-codes': return { codes: [...new Set(searchProducts().map(item => item.code))] };
    case 'product-names':
      return { rows: query.trim().length < 2 ? [] : searchProducts(query).slice(0, 20)
        .map(item => [item.name, item.strength, item.form].filter(Boolean).join(' ')) };
    case 'rhk10': {
      const codes = published('diagnosisCodes');
      return pageOf(query.trim() ? searchIcd10(query, Infinity, codes, today) : validIcd10(codes, today), page, 20);
    }
    case 'rfk': return pageOf(searchRfk(query, Infinity), page, 20);
    case 'ncsp':
    case 'ncsp-primary': return pageOf(searchProcedures(query, Infinity, kind === 'ncsp-primary'), page, 20);
    case 'operation': {
      const services = operations();
      const local = sample ? services : services.filter(item => item.id === 'cvc');
      const cvc = local.find(item => item.id === 'cvc');
      const direct = cvc && query.trim() && match(query, cvc.label, cvc.ncsp, ...cvcTerms) ? [cvc] : [];
      const byProcedure = new Map(local.map(item => [item.ncsp, item]));
      const rows = searchProcedures(query, Infinity, true).map(([code]) =>
        byProcedure.get(code) || nationalOperations.get('ncsp-' + code)).filter(Boolean);
      const tariffs = [...nationalOperations.values()].filter(item => item.hif && match(query, item.hif, item.label));
      // A procedure with a study calendar opens its normal order form. Keep explicit
      // theatre codes available for cases that need the operating team.
      const studies = studyCatalogue(orderConfig()).filter(entry => entry.procedure || (query.trim() && entry.type === 'service' && nationalServices.has(entry.open.serviceId)));
      const matches = searchCatalogue(studies, query, text => recordText(text, language === 'et' ? 'et' : 'en'));
      const result = pageOf([...direct, ...matches, ...tariffs, ...rows.filter(item => !direct.includes(item))], page, 20);
      return { ...result, rows: result.rows.map(item => item.open ? {
        id: item.id, label: item.label, specialty: item.specialty, study: true, detail: nationalServices.get(item.open.serviceId),
      } : item) };
    }
    case 'tariff': return pageOf([...nationalTariffs.values()].filter(item =>
      (filter === 'recode' ? codeOn(item, date || today) : activeOn(item, date || today)) &&
      match(query, item.label, item.codes, item.kind)), page, 20);
    case 'service': {
      const config = orderConfig();
      const procedures = config.services.filter(isProcedureStudy);
      return pageOf(config.nationalStudies ? [...procedures, ...nationalServices.values()]
        .filter(item => match(query, item.label, item.specialty, recordText(item.label, language === 'et' ? 'et' : 'en'))) : [], page, 20);
    }
    case 'lab-groups':
    case 'lab-browse': {
      const index = (system === 'elhr' ? registryLabs : allLabs).get(labRoute);
      if (kind === 'lab-groups') return { groups: index.groups, total: index.all.length };
      const result = pageOf(filter ? index.byGroup.get(filter) || [] : index.all, page, 40);
      return { ...labPage(result.rows, result.total, labPrices(result.rows.map(item => item.id))), groups: page ? undefined : index.groups };
    }
    case 'lab': {
      const panels = labRoute === 'external' ? [] : query.trim() ? searchLabChoices(searchableLabPanels, query) : orderGroups;
      const registry = labRows(query).filter(([code]) => !labRoute || labRouteFor(labIdForCode(code)) === labRoute);
      const result = pageOf([...panels, ...registry], page, 40);
      // A local synonym may find a mapped test whose registry name did not match.
      // Return it only once, even if its registry row is on a later page.
      const matched = query.trim() && !page ? new Set(registry.map(([code]) => labIdForCode(code))) : null;
      // Local results render immediately in the browser, even when the registry match is on a later page.
      // Include their prices up front, in both languages, without repeating the registry choices.
      const displayed = matched && labRoute !== 'external' && !panelQuery(query)
        ? searchLabChoices(Object.values(configuredTests).filter(item => catalogueTest(item.id) && !panelForAnalyte(item.id)), query).map(item => item.id)
        : [];
      const local = displayed.filter(id => !matched.has(id));
      const rows = result.rows.map(row => Array.isArray(row) ? labIdForCode(row[0]) : 'panel:' + row.id);
      return { total: result.total, rows, details: result.rows.map(row => Array.isArray(row) ? row : null), local, prices: labPrices([...new Set([...rows, ...displayed])]) };
    }
    case 'imaging': {
      const matches = findImagingStudies(orderConfig(), query, modality, hospital || null).filter(item => nationalImaging.has(item.id));
      const result = pageOf(matches, page, 20);
      return { total: result.total, rows: result.rows.map(item => nationalImaging.get(item.id)) };
    }
    case 'order-groups':
    case 'orders': {
      const group = input.group ?? '', site = input.site ?? '';
      if (typeof site !== 'string' || site.length > 100 || (site && (kind !== 'orders' || filter !== 'radiology' || !group))) fail(400, 'Invalid catalogue query.');
      if (typeof group !== 'string' || group.length > 160 || ((kind === 'order-groups' || group) && !['radiology', 'endoscopy', 'services', 'surgery'].includes(filter))) fail(400, 'Invalid catalogue query.');
      if (filter && !['laboratory', 'radiology', 'endoscopy', 'consultations', 'services', 'surgery'].includes(filter)) fail(400, 'Unknown order section.');
      if (modality !== 'all' && (filter !== 'radiology' || !imagingModalities.some(item => item.label === modality))) fail(400, 'Invalid catalogue query.');
      const entries = orderCatalogue(orderConfig(), sample ? operations() : [])
        .filter(item => details[item.type]?.has(item.open.studyId || item.open.serviceId) || query.trim() && item.type === 'laboratory')
        .filter(item => (!filter || orderSection(item) === filter) && (modality === 'all' || modality === item.modality));
      // Browse national studies in the same clinical groups as configured choices.
      // Resolve chapter names on the server where the complete NCSP index lives.
      const groupOf = entry => (entry.id.startsWith('surgery:ncsp-') && procedures.get(entry.code[0])?.[1]) || orderBrowseGroup(entry);
      if (kind === 'order-groups') {
        return { groups: [...Map.groupBy(entries, groupOf)].map(([label, items]) => ({
          label, count: items.length,
          ...(filter === 'radiology' ? { sites: [...Map.groupBy(items, entry => entry.site)].map(([site, rows]) => ({ site, count: rows.length })) } : {}),
        })) };
      }
      const matches = searchCatalogue(group ? entries.filter(item => groupOf(item) === group && (!site || item.site === site)) : entries, query, text => recordText(text, language === 'et' ? 'et' : 'en'));
      // Only construct the visible page. Mapped entries already appear in the configured laboratory list.
      const extra = filter && filter !== 'laboratory' ? [] : labRows(query).filter(([code]) => tests[labIdForCode(code)]?.elhr);
      const configured = matches.filter(item => item.type === 'laboratory');
      const otherMatches = matches.filter(item => item.type !== 'laboratory');
      const all = query.trim() ? [...configured, ...extra, ...otherMatches] : [...matches, ...extra];
      const result = pageOf(all, page, 40);
      result.rows = result.rows.map(item => {
        if (!Array.isArray(item)) return item;
        const [code, et, en] = item, id = labIdForCode(code);
        return { id: 'lab:test:' + id, type: 'laboratory', specialty: 'Laboratory', group: 'ELHR', code,
          label: language === 'et' ? et : en || et, open: { testIds: [id] }, instructions: '', detail: item };
      });
      return { total: result.total, rows: result.rows.map(({ terms, ...item }) => ({
        ...item, detail: item.detail || details[item.type]?.get(item.open.studyId || item.open.serviceId),
      })) };
    }
    default: fail(400, 'Unknown catalogue search.');
  }
}

// Resolve only identifiers actually present in the visibility-filtered workspace.
// This keeps saved orders and chart labels usable after reload.
export function linkedCatalogues(data) {
  const selected = { sample };
  function include(key, ids, lookup) {
    const rows = [...new Set(ids.filter(Boolean))].map(lookup).filter(Boolean);
    if (rows.length) selected[key] = rows;
  }
  const records = data.records || [];
  const orders = [...(data.orders || []), ...(data.currentUser?.labFavorites || [])];
  include('laboratory', [...orders.flatMap(order => order.testIds || []),
    ...(data.labResults || []).flatMap(row => Object.keys(row.qualitative || {}))], id => labs.get(tests[id]?.elhr));
  include('rhk10', records.flatMap(record => (record.diagnoses || []).map(item => item.code)),
    code => findIcd10(code));
  include('rfk', records.flatMap(record => (record.specialties || []).flatMap(item => item.values?.rfk || [])),
    code => categories.get(code));
  include('ncsp', (data.orIcu?.operations || []).flatMap(item => [item.ncsp, ...operationCodes(item)]),
    code => procedures.get(code));
  include('imaging', (data.imagingOrders || []).map(item => item.studyId), id => nationalImaging.get(id));
  include('service', (data.serviceOrders || []).map(item => item.serviceId), id => nationalServices.get(id));
  // Send only the links needed to reproduce this user's billing rows, including
  // explicit nulls for cases requiring review. Prices never come from the client.
  const events = records.flatMap(record => record.events || []);
  const operations = data.orIcu?.operations || [];
  const keys = [...(data.orders || []).flatMap(order => labBillingItems(order).map(item => item.key)),
    ...events.map(eventTariffKey), ...operations.flatMap(op => (op.services || []).map(item => item.tariffKey)),
    ...operations.flatMap(op => unlinkedOperations(op).map(code => 'ncsp:' + code))];
  include('tariffLinks', keys, key => tariffLinks.has(key) && [key, tariffLinks.get(key)]);
  const billed = [...(data.billing?.stored || []), ...(data.billing?.plans || []).flatMap(plan => plan.items || [])];
  include('tariff', [...billed.flatMap(item => [item.recodedServiceId, item.serviceId, item.tariffId]),
    ...events.map(item => item.tariffId), ...operations.map(item => item.serviceId),
    ...(selected.tariffLinks || []).map(([, id]) => id)], id => nationalTariffs.get(id));
  return selected;
}
