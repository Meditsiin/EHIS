// Demo crosswalk, built once on the server. Missing details must never turn into
// a guessed tariff. A null link marks a case for the billing coder.
import { privateCatalogue } from './ehr-private-catalogues.mjs';

const procedures = {
  'services-seed-1': '6361', 'services-seed-3': '7709', 'services-spirography': '6301',
  'services-gastroscopy': '7551', 'services-colonoscopy': '7558', 'services-chest-drain': '7745',
};

// Additional explicit pairs where the Estonian service descriptions differ.
// No matching by partial names, NCSP chapter, or similarity.
const operations = {
  '0J2108': 'JKA00 JKA10 JKA20 JKA96',
  '0J2205': 'JKA11 JKA21 JKA97',
  '0J2115': 'JAB10 JAB20 JAB30 JAB96 JAC10 JAC30 JAC96 JAF10 JAF20 JAF30 JAF96',
  '0J2217': 'JAB11 JAB97 JAC11 JAC97 JAF11 JAF97',
  '0J2116': 'JAD10 JAD20 JAD30 JAD96 JAE10',
  '0J2218': 'JAD11 JAD97',
  '0N2139': 'NFB12 NFB19 NFB40', '0N2140': 'NFB20',
  '1M2106': 'MCA00 MCA10 MCA20', '70904': 'CJE00',
  // SIM17: splenectomy and pelvic external fixation from the trauma templates.
  '0J2112': 'JMA10', '0N2132': 'NEJ29',
};

const ultrasound = {
  PEAAJU_IMIK: '7940', KILPNAARE: '7950', KOHT_VAAGEN: '7953', KOHT_VAAGEN_IMIK: '7953',
  KOHT: '7956', VAAGEN: '7958', MAKS_KA: '7966', EESNAARE_REKTAALNE: '7960',
  EMAKAS_MUNASARI_VAGINAALNE: '7954', EMAKAS_MUNAJUHA_VAGINAALNE_KA: '7962',
};
function imagingFee(alias, name) {
  const part = alias.replace(/_(P|V)$/, '').slice(3);
  if (alias.startsWith('UH_')) {
    if (/^UH_RIND_[PV]$/.test(alias)) return '7952';
    if (/^(OLG|KYYNARLIIGES|RANNE|PUUS|POLV|HYPPELIIGES|LIIGES)$/.test(part)) return '7946';
    if (/^(?:[A-Z]+_)?PEHME_KUDE$/.test(part)) return '7948';
    if (/^(?:KAELA_|YJ_|AJ_)?ARTER$/.test(part)) return '7941';
    if (/^(?:KAELA_|YJ_|AJ_)?VEEN$/.test(part)) return '7942';
    return ultrasound[part];
  }
  if (!alias.startsWith('KT_')) return;
  if (part === 'PEAAJU_PERF') return '7974';
  if (part === 'PEAAJU') return '7991';
  if (part === 'SYDA') return '7973';
  // Only a single region with a documented protocol. Multi-region studies,
  // angiography, extra phases, contrast quantities and supplements need review.
  if (!/^(KOLJU|LOUALUU|YLALOUG|ALALOUG|ALALOUALIIGES|NKK|OIMULUU|SILMAKOOBAS|KAEL|LS_[CTL]|LS_TH|OLG|OLAVARS|KYYNARLIIGES|KYYNARVARS|RK|KOPS_HR|PUUS|REIS|POLV|SAAR|HYPPELIIGES|LABAJALG|VAAGNAVOODE|SIL)(?:_SPEKTRAAL)?(?:_NATIIV)?$/.test(part)) return;
  if (name.includes('natiivis')) return '7975';
  if (name.includes('soonesisese joodipõhise kontrastainega')) return '7978';
}

// The last band only applies where TORU lists a single tariff for three or more
// views. Additional per-view charges are not inferred.
const xray = {
  head: ['7900', '7901', '7902'], chest: ['7903', '7904', '7905'], spine: ['7906', '7907'],
  abdomen: ['7909', '7910', '7911'], pelvis: ['7912', '7913', '7914'],
  upper: ['7915', '7916'], lower: ['7918', '7919'],
};
function xrayRegion(alias) {
  const part = alias.replace(/_(P|V)$/, '').slice(3);
  if (/^(KOLJU|ALALOUG|NINALUU|NINANEEL|NKK|SARNALUU|SILMAKOOBAS)$/.test(part)) return 'head';
  if (/^(RK|RINNAK|ROIE)$/.test(part)) return 'chest';
  if (/^LS_(C|TH|L)$/.test(part)) return 'spine';
  if (/^(VAAGNAVOODE|SYMFYYS)$/.test(part)) return 'pelvis';
  if (/^(OLG|OLAVARS|KYYNARLIIGES|KYYNARVARS|LABAKASI|RANNE|SORM)$/.test(part)) return 'upper';
  if (/^(HYPPELIIGES|KANDLUU|LABAJALG|POLV|POLVEKEDER|PUUS|REIS|SAAR|VARVAS)$/.test(part)) return 'lower';
}

export function buildTariffLinks({ tariffs, exams, ncsp, elhr }, labCodesByTariff = privateCatalogue('ehis-lab-tariffs.json')) {
  const links = new Map(), byCode = new Map(tariffs.map(row => [row[0], row[3]]));
  function link(key, fee, group) {
    links.set(key, fee && byCode.get(fee) === group ? 'tk-' + fee : null);
  }
  const lab = (code, fee) => link('lab:' + code, fee, 'LABORATOORSED UURINGUD');
  const fees = new Map();
  if (labCodesByTariff !== undefined) {
    if (!labCodesByTariff || typeof labCodesByTariff !== 'object' || Array.isArray(labCodesByTariff))
      throw Error('Expected a tariff mapping in ehis-lab-tariffs.json');
    for (const [fee, codes] of Object.entries(labCodesByTariff)) {
      if (!/^\d{5}$/.test(fee) || typeof codes !== 'string' || byCode.get(fee) !== 'LABORATOORSED UURINGUD')
        throw Error('Invalid laboratory tariff in ehis-lab-tariffs.json');
      for (const code of codes.split(' ')) {
        if (!/^(?:\d+-\d|ELHR-\d+)$/.test(code) || fees.has(code))
          throw Error('Invalid or duplicate laboratory code in ehis-lab-tariffs.json');
        fees.set(code, fee);
      }
    }
  }
  for (const [code] of elhr.rows) lab(code, fees.get(code));
  // Direct matches for tests and panels explicitly named in TORU.
  for (const [code, fee] of Object.entries({
    '58410-2': '66201', 'ELHR-2124': '66201', '57021-8': '66202',
    '14749-6': '66101', '4548-4': '66118', '33910-1': '66111',
    '1743-4': '66106', '30239-8': '66106', '61151-7': '66100', lactate: '66108',
    // In-house poisoning and pregnancy tests: paracetamol and salicylate, ethanol, serum hCG (hormone immunoassay).
    '3298-7': '66144', '4024-6': '66144', '5643-2': '66142', '19080-1': '66706',
  })) lab(code, fee);
  // A local order without enough acquisition details is not a national tariff.
  for (const key of ['imaging:review', 'procedure:services-seed-2', 'procedure:services-echo', 'procedure:services-enmg']) links.set(key, null);
  const study = (key, fee) => link(key, fee, 'UURINGUD JA PROTSEDUURID');
  function projections(key, region) {
    for (const [index, fee] of (xray[region] || []).entries()) study(key + ':' + (index + 1), fee);
  }
  for (const [code, name, alias] of exams) {
    const key = 'imaging:tehik-' + code;
    study(key, imagingFee(alias, name));
    if (alias.startsWith('RG_')) projections(key, xrayRegion(alias));
  }
  for (const region of ['head', 'chest', 'spine', 'abdomen', 'pelvis', 'hip']) {
    projections('imaging:xr:' + region, region === 'hip' ? 'lower' : region);
  }
  for (const [field, prefix] of [['1.5 T', '7920'], ['3 T', '7925']]) {
    for (let band = 0; band < 4; band++) study('imaging:mr:' + field + ':' + band, prefix + band);
  }
  for (const [id, fee] of Object.entries({
    'us:abdomen': '7956', 'us:pelvis': '7958', 'us:abdomen-pelvis': '7953',
    'nm:thyroid': '79405', 'nm:lung': '79435', 'nm:pet': '79450',
  })) study('imaging:' + id, fee);
  for (const region of ['chest', 'abdomen', 'pelvis', 'hip']) {
    study('imaging:ct:' + region + ':native', '7975');
    study('imaging:ct:' + region + ':contrast', '7978');
  }
  for (const [id, fee] of Object.entries(procedures)) {
    const group = byCode.get(fee);
    link('procedure:' + id, fee, group === 'INVASIIVSED UURINGUD JA PROTSEDUURID' ? group : 'UURINGUD JA PROTSEDUURID');
  }
  const exact = new Map(), explicit = new Map();
  for (const [fee, name, , group] of tariffs) {
    if (group !== 'OPERATSIOONID') continue;
    const key = name.trim().toLowerCase();
    exact.set(key, exact.has(key) ? null : fee);
  }
  for (const [fee, codes] of Object.entries(operations)) for (const code of codes.split(' ')) explicit.set(code, fee);
  for (const [code, name] of ncsp.rows) {
    if (code.length !== 5 || code.startsWith('Z')) continue;
    link('ncsp:' + code, explicit.get(code) || exact.get(name.trim().toLowerCase()), 'OPERATSIOONID');
  }
  // A chest drain (NCSP GAA10) is a procedure tariff, not an operation.
  link('ncsp:GAA10', '7745', 'UURINGUD JA PROTSEDUURID');
  return links;
}
