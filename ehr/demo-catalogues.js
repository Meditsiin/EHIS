import { ncsp, tariffs, exams } from './catalogue-data.js';
// Read-only reference data. Local configuration stays small and takes precedence.
// Durations, staff and routing are demo assumptions, not part of the national lists.

const kinds = {
  'AMBULATOORSED VASTUVÕTUD': 'Visit', 'VOODIPÄEVAD': 'Bed day', 'OPERATSIOONID': 'Operation',
  'LABORATOORSED UURINGUD': 'Lab test', 'RAVIMID': 'Medicine', 'BIOLOOGILISED RAVIMID': 'Medicine', 'VAKTSIINID': 'Medicine',
};
const isTest = group => group === 'UURINGUD JA PROTSEDUURID' || group === 'INVASIIVSED UURINGUD JA PROTSEDUURID';
export const nationalTariffs = new Map(tariffs.map(([code, label, price, group, validFrom, validTo]) => {
  const id = 'tk-' + code;
  const kind = isTest(group) && code.startsWith('79') ? 'Imaging' : kinds[group] || 'Procedure';
  return [id, { id, label, price, kind, codes: code, validFrom, validTo, source: 'manual:' + id, studyPrice: '', minutes: '', resource: '', required: '', linked: '' }];
}));
export const billingChoices = config => [...config.services, ...nationalTariffs.values()];
export const billingService = (config, id) => config.services?.find(item => item.id === id) || nationalTariffs.get(id);

function specialtyOf(code, label) {
  if ((Number(code) >= 7545 && Number(code) <= 7599) || /endoskoop|gastroskoop|koloskoop|bronhoskoop|söögitoru.*skoopia/i.test(label)) return 'Endoscopy';
  if (/dialüüs|neeruasendus/i.test(label)) return 'Nephrology';
  if (/südame|koronaar|elektrokardio/i.test(label)) return 'Cardiology';
  if (/^62/.test(code)) return 'Neurology';
  if (/füsioteraap|tegevusteraap|taastusravi/i.test(label)) return 'Rehabilitation';
  return 'Internal medicine';
}
const services = tariffs.filter(([code, label, , group]) => isTest(group) && !code.startsWith('79') && !/^lisatasu/i.test(label))
  .map(([code, label]) => {
    const specialty = specialtyOf(code, label);
    return { id: 'tk-' + code, label: code + ' · ' + label, specialty, filler: specialty === 'Rehabilitation' ? 'Physiotherapist' : 'Doctor', minutes: 30, approval: 'Not needed', instructions: '' };
  });
export const nationalServices = new Map(services.map(item => [item.id, item]));
export const serviceChoices = config => config.nationalStudies ? config.services.concat([...nationalServices.values()]) : config.services;

const modalityFor = { MT: 'MRI', KT: 'CT', KKT: 'CT', UH: 'Ultrasound', UHP: 'Ultrasound', RU: 'Ultrasound', RG: 'Radiograph', RGP: 'Radiograph', RSK: 'Radiograph', MG: 'Radiograph', OPT: 'Radiograph' };
// English search synonyms only. The Estonian designation remains the order text.
const anatomy = [
  [/peaaju/, 'brain head'], [/kolju/, 'skull head'], [/kaela/, 'neck'], [/rindkere|kopsu/, 'chest thorax lung'],
  [/kõhu/, 'abdomen abdominal'], [/vaagna/, 'pelvis pelvic'], [/lülisamba/, 'spine'], [/puusa/, 'hip'],
  [/põlve/, 'knee'], [/õla/, 'shoulder'], [/randme/, 'wrist'], [/neeru/, 'kidney renal'], [/maksa/, 'liver'],
  [/jäseme/, 'extremity limb'], [/parema/, 'right'], [/vasaku/, 'left'], [/kontrastainega/, 'contrast'],
  // SIM17: the trauma CT under the words clinicians search with.
  [/(kogu keha|kehatüve) kompuutertomograafia/, 'whole body trauma polytrauma polütrauma traumaprotokoll'],
];
// The anatomical segment of the TEHIK exam code is for browsing only.
// Selecting an exam still submits the original study, including its exact site.
const siteByCode = {
  A: 'Head and neck', B: 'Spine', C: 'Upper limb', D: 'Chest',
  E: 'Abdomen and pelvis', F: 'Lower limb', FD: 'Pelvis',
  YY: 'Multiple regions', YT: 'Blood vessels', ZT: 'Blood vessels',
};
function examSite(code) {
  if (code === 'DEMO.MR') return 'Head and neck';
  const region = code.split('.')[1] || '';
  return siteByCode[region] || siteByCode[region[0]] || 'Other regions';
}
const imaging = exams.map(([code, name, alias]) => {
  const modality = modalityFor[alias.split('_')[0]];
  return { id: 'tehik-' + code, site: examSite(code), label: name + ' · ' + code, modality, code, alias, synonyms: anatomy.filter(([pattern]) => pattern.test(name)).map(([, words]) => words).join(' '), contrast: /kontrastainega/i.test(name) };
});
export const nationalImaging = new Map(imaging.map(item => [item.id, item]));
export function imagingChoices(config) {
  if (!config.nationalStudies) return config.imaging;
  const bases = new Map(config.imaging.filter(item => ['imaging-ct', 'imaging-mr', 'imaging-us', 'imaging-xr'].includes(item.id)).map(item => [item.modality, item]));
  return config.imaging.concat([...nationalImaging.values()].filter(item => bases.has(item.modality)).map(item => ({ ...bases.get(item.modality), ...item })));
}

// An NCSP code does not establish a tariff. Z codes are qualifiers, not standalone operations.
const operations = [
  ...tariffs.filter(row => row[3] === 'OPERATSIOONID').map(([hif, label]) => ({ id: 'tk-' + hif, label, hif, ncsp: '', category: 'Operation', minutes: 60, cleaning: 15 })),
  ...ncsp.rows.filter(([code]) => code.length === 5 && !code.startsWith('Z')).map(([ncsp, label, english]) => ({
    id: 'ncsp-' + ncsp, label, english, ncsp, hif: '', category: ncsp.startsWith('W') ? 'Anaesthesia procedure' : /^[TUX]/.test(ncsp) ? 'Outside operating centre' : 'Operation', minutes: 60, cleaning: 15,
  })),
];
export const nationalOperations = new Map(operations.map(item => [item.id, item]));
export function operationChoices(local) {
  const configured = new Set(local.map(item => item.ncsp));
  return local.concat([...nationalOperations.values()].filter(item => !item.ncsp || !configured.has(item.ncsp)));
}
