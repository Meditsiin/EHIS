// Short examples for the teaching scenarios, authored separately from the imports.
// Keep the identifiers used by existing demo orders and lab mappings.
import { immunologyLabels, immunologyTests } from './immunology.js';
import { labLoinc } from './lab-mappings.js';

const list = (key, group, title, rows, source = 'https://teabekeskus.tehik.ee/et/loendid') =>
  ({ key, group, title: title + ' · Demo', version: 'demo', rows, source });

export default {
  rhk10: list('rhk10', 'Diagnoses', 'RHK-10', [
    ['A00', 'Koolera', 'Cholera'], ['A00.0', 'Klassikaline koolera', 'Classical cholera'],
    ['A00.9', 'Täpsustamata koolera', 'Cholera, type unknown'],
    ['K80', 'Sapikivid', 'Gallstones'], ['K80.1', 'Sapipõiekivi, põletik'],
    ['K80.3', 'Sapijuhakivi, sapiteede põletik'], ['K80.4', 'Sapijuhakivi, sapipõie põletik'],
    ['K80.8', 'Muud sapikivid'],
  ]),
  ncsp: list('ncsp', 'Procedures', 'NCSP', [
    ['AAA00', 'Demo A'], ['JKA21', 'Sapipõie operatsioon'], ['JAB30', 'Songa operatsioon'],
    ['JEA10', 'Demo JEA10'], ['ZCG50', 'Demo Z'],
    ...'JEA01 NFB49 NFB12 NFJ64 NFJ84 NCJ62 JKE18 CJE20 ABE10 FYA00 FPE10 TPX40 JAL21 PAP20 PAH10'
      .split(' ').map(code => [code, 'Demo ' + code]),
  ]),
  rfk: list('rfk', 'Rehabilitation', 'RFK', [['d450', 'Kõndimine', 'Walking']]),
  atc: list('atc', 'Medicines', 'ATC', [['A10BA02', 'Metformiin'], ['N02BE01', 'Paratsetamool']],
    'https://www.ravimiregister.ee/?pv=PublicDownloads'),
  elhr: list('elhr', 'Laboratory', 'ELHR', Object.entries(labLoinc).map(([id, code]) =>
    [code, id === 'hb' ? 'Hemoglobiin' : immunologyLabels[immunologyTests[id]?.label] || id.toUpperCase()]), 'https://elhr.digilugu.ee/'),
  catalogues: [],
  tariffs: [
    ['6301', 'Demo · Spirograafia', 24.79, 'UURINGUD JA PROTSEDUURID', '2026-04-01', ''],
    ['7551', 'Demo · Ösofagogastroduodenoskoopia', 75.76, 'UURINGUD JA PROTSEDUURID', '2025-01-01', ''],
    ['10901', 'Demo · Operatsioon', 100, 'OPERATSIOONID', '2025-01-01', ''],
  ],
  exams: [
    ['MPG.AI.DG.JD', 'Demo · kolju KT', 'KT_DEMO'],
    ['DEMO.MR', 'Demo · peaaju MRT kontrastainega', 'MT_DEMO_CONTRAST'],
  ],
  products: [
    ['demo-1', 'Demo A', 'N02BE01', 'paratsetamool', '500mg', 'tablett', 'suukaudne', '', [['DEMO001', '10 TK']]],
    ['demo-2', 'Demo B', 'A10BA02', 'metformiin', '500mg', 'tablett', 'suukaudne', '', [['DEMO002', '20 TK']]],
  ],
};
