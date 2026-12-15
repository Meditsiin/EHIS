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
    // SIM14 2O9: clinical names (from the NCSP release), so the procedure pickers never show "Demo A".
    ['AAA00', 'Eksploratiivne kraniotoomia', 'Exploratory craniotomy'], ['JKA21', 'Laparoskoopiline koletsüstektoomia', 'Laparoscopic cholecystectomy'],
    ['JAB30', 'Kubemesonga likvideerimine proteesimaterjaliga', 'Repair of inguinal hernia using prosthetic material'],
    ['JEA10', 'Apendektoomia koos dreenimisega', 'Appendectomy with drainage'], ['ZCG50', 'Kornea ja skleera tüviraku autoplastika', 'Use of limbal stem cell autograft'],
    ['JEA01', 'Laparoskoopiline apendektoomia', 'Laparoscopic appendectomy'], ['NFB49', 'Puusaliigese totaalendoproteesimine', 'Total hip replacement'],
    ['NFB12', 'Puusaliigese esmane proteesimine osalise proteesiga kasutades tsementi', 'Primary partial prosthetic replacement of hip joint using cement'],
    ['NFJ64', 'Reieluumurru sisemine fiksatsioon plaadi ja kruvidega', 'Internal fixation of fracture of femur using plate and screws'],
    ['NFJ84', 'Reieluumurru sisemine fiksatsioon muul meetodil', 'Internal fixation of fracture of femur using other methods'],
    ['NCJ62', 'Küünarvarreluu murru sisemine fiksatsioon plaadi ja kruvidega', 'Internal fixation of fracture of forearm using plate and screws'],
    ['JKE18', 'Sapijuha endoskoopiline stentimine', 'Endoscopic insertion of stent into bile duct'],
    ['CJE20', 'Fakoemulsifikatsioon koos kunstläätse implantatsiooniga', 'Phakoemulsification with implantation of artificial lens'],
    ['ABE10', 'Müelotseele või meningotseele ekstsisioon ja korrektsioon', 'Excision and repair of myelocele or meningocele'],
    ['FYA00', 'Koronaarangiograafia', 'Coronary angiography'], ['FPE10', 'Südame tehisrütmuri implantatsioon', 'Implantation of cardiac pacemaker'],
    ['TPX40', 'Tsentraalveenikateetri paigaldus', 'Central venous catheter insertion'],
    ['JAL21', 'Peritoneumi lesiooni laparoskoopiline ekstsisioon', 'Laparoscopic excision of lesion of peritoneum'],
    ['PAP20', 'A. carotis communis’e perkutaanne plastika', 'Percutaneous plastic repair of common carotid artery'],
    ['PAH10', 'Bypass truncus brachiocephalicus’el', 'Bypass from brachiocephalic trunk'],
    ['MCA10', 'Keisrilõige emaka alumises segmendis', 'Lower uterine segment caesarean section'],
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
