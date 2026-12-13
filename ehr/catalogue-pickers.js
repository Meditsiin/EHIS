import { tariffLinks, sample, selectCatalogueSource } from './catalogue-data.js';
import { rememberLab, clearLabSelections } from './model.js';
import { rememberDiagnosis, clearDiagnosisSelections } from './icd10.js';
import { rememberProcedure, clearProcedureSelections } from './procedure-codes.js';
import { rememberRfk, clearRfkSelections } from './specialties.js';
import { nationalImaging, nationalOperations, nationalServices, nationalTariffs } from './demo-catalogues.js';
import { getLanguage, recordText, t } from './i18n.js';
import { queueSearchPages } from './catalogue-client.js';

const indexes = { imaging: nationalImaging, operation: nationalOperations, surgery: nationalOperations,
  service: nationalServices, tariff: nationalTariffs };

export function rememberChoice(kind, item) {
  if (kind === 'operation' && item.study) { if (item.detail) rememberChoice('service', item.detail); }
  else if (kind === 'tariffLinks') tariffLinks.set(item[0], item[1]);
  else if (kind === 'laboratory') rememberLab(item);
  else if (kind === 'rhk10') rememberDiagnosis(item);
  else if (kind === 'rfk') rememberRfk(item);
  else if (kind === 'ncsp' || kind === 'ncsp-primary') rememberProcedure(item);
  else if (indexes[kind] && /^(tk|tehik|ncsp)-/.test(item.id)) indexes[kind].set(item.id, item);
}

let currentSession;
export function restoreCatalogueSelections(selections = {}, session) {
  const sourceChanged = typeof selections.sample === 'boolean' && selections.sample !== sample;
  selectCatalogueSource(selections.sample);
  if (sourceChanged || session && session !== currentSession) {
    currentSession = session;
    for (const map of Object.values(indexes)) map.clear();
    clearDiagnosisSelections();
    clearProcedureSelections();
    clearRfkSelections();
    clearLabSelections();
    tariffLinks.clear();
  }
  for (const [kind, items] of Object.entries(selections)) {
    if (!Array.isArray(items)) continue;
    for (const item of items) rememberChoice(kind, kind === 'rfk' ? [item[0], item.slice(0, 4).filter(Boolean).join(' · ')] : item);
  }
}

function option(kind, item) {
  const et = getLanguage() === 'et';
  switch (kind) {
    case 'rhk10': return [item.code, item.code + ' · ' + (et ? item.et : item.name)];
    case 'rfk': return item.slice(0, 2);
    case 'operation': return [item.id, item.study
      ? [recordText(item.label), recordText(item.specialty), t('Study')].join(' · ')
      : [item.ncsp || item.hif, !et && item.english || recordText(item.label), t('Operation case')].join(' · ')];
    case 'service': return [item.id, recordText(item.label) + ' · ' + recordText(item.specialty)];
    case 'tariff': return [item.id, item.label + ' · ' + item.codes];
    default: return [item[0], item[0] + ' · ' + (!et && item[2] || item[1])];
  }
}

export function lookupOptions(select, query, receive, failed) {
  const kind = select.dataset.reference;
  const date = select.dataset.date || select.form?.querySelector('#bil-date')?.value;
  queueSearchPages(select, { kind, query, date, language: getLanguage(), filter: select.id === 'bil-recode' ? 'recode' : '' }, (rows, next) => {
    receive(rows.map(item => [...option(kind, item), () => rememberChoice(kind, item)]), next);
  }, failed);
}
