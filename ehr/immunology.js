// Orderable serum antibody screens. Each code refers to a presence result, never a titre or concentration.
// Local ID, LOINC, short name, English and Estonian labels, additional search terms.
const screens = [
  ['ana', '8061-4', 'ANA', 'Antinuclear antibodies (ANA)', 'Tuumavastased antikehad (ANA)', 'anti-nuclear antibodies', 'antinukleaarsed antikehad'],
  ['anca', '17355-9', 'ANCA IgG', 'Antineutrophil cytoplasmic antibodies (ANCA IgG)', 'Neutrofiilide tsütoplasma vastane IgG (ANCA)', 'anti-neutrophil cytoplasmic antibodies'],
  ['canca', '17353-4', 'c-ANCA', 'Cytoplasmic ANCA (IIF)', 'Tsütoplasmaatiline ANCA (IIF)', 'cANCA'],
  ['panca', '17357-5', 'p-ANCA', 'Perinuclear ANCA (IIF)', 'Perinukleaarne ANCA (IIF)', 'pANCA'],
  ['mpo', '81787-4', 'MPO IgG', 'Myeloperoxidase antibodies (anti-MPO IgG)', 'Müeloperoksüdaasivastane IgG (anti-MPO)', 'MPO-ANCA'],
  ['pr3', '69957-9', 'PR3 IgG', 'Proteinase 3 antibodies (anti-PR3 IgG)', 'Proteinaas 3 vastane IgG (anti-PR3)', 'PR3-ANCA'],
  ['gbm', '58796-4', 'Anti-GBM', 'Glomerular basement membrane IgG (IIF)', 'Glomerulaarse basaalmembraani vastane IgG (IIF)', 'GBMA'],
  ['dsdna', '63379-2', 'Anti-dsDNA', 'Double-stranded DNA antibodies (IgG)', 'DNA kaksikahela vastane IgG', 'dsDNA'],
  ['ena', '63391-7', 'ENA', 'Extractable nuclear antibody screen (ENA)', 'Ekstraheeritavate tuumaantigeenide vastased antikehad (ENA)', 'CTD IgG mix'],
  ['ssa', '17585-1', 'SSA/Ro', 'Anti-SSA (Ro) IgG', 'SSA (Ro) vastane IgG', 'SS-A', 'Sjögren'],
  ['ssb', '17588-5', 'SSB/La', 'Anti-SSB (La) IgG', 'SSB (La) vastane IgG', 'SS-B', 'Sjögren'],
  ['sm', '21523-6', 'Anti-Sm', 'Smith antibodies (IgG)', 'Sm-antigeeni vastane IgG'],
  ['scl70', '21518-6', 'Anti-Scl-70', 'Scl-70 antibodies (IgG)', 'Scl-70 vastane IgG', 'Scl70'],
  ['jo1', '44332-5', 'Anti-Jo-1', 'Jo-1 antibodies (IgG)', 'Jo-1 vastane IgG', 'Jo1'],
  ['cenpb', '53981-7', 'CENP-B', 'Centromere B antibodies', 'Tsentromeer B vastased antikehad', 'anticentromere'],
  ['rf', '33910-1', 'RF', 'Rheumatoid factor screen', 'Reumatoidfaktori sõeluuring'],
  ['ccp', '42898-7', 'Anti-CCP', 'Cyclic citrullinated peptide antibodies (IgG)', 'Tsüklilise tsitrulleeritud peptiidi vastane IgG', 'ACPA'],
  ['ama', '14236-4', 'AMA', 'Antimitochondrial antibodies', 'Mitokondritevastased antikehad'],
  ['asma', '14252-1', 'ASMA', 'Smooth muscle antibodies', 'Silelihastevastased antikehad', 'SMA'],
  ['ttgiga', '35280-7', 'tTG IgA', 'Tissue transglutaminase IgA', 'Koe transglutaminaasi vastane IgA', 'celiac', 'coeliac', 'tsöliaakia'],
  ['emaiga', '10362-2', 'EMA IgA', 'Endomysial IgA', 'Endomüüsiumivastane IgA', 'celiac', 'coeliac', 'tsöliaakia'],
  ['acligg', '24385-7', 'aCL IgG', 'Anticardiolipin IgG', 'Kardiolipiinivastane IgG', 'ACLA'],
  ['acligm', '24386-5', 'aCL IgM', 'Anticardiolipin IgM', 'Kardiolipiinivastane IgM', 'ACLA'],
  ['b2gpigg', '43914-1', 'β2GPI IgG', 'Beta-2 glycoprotein I antibodies (IgG)', 'Beeta-2-glükoproteiin I vastane IgG', 'B2GP1 IgG'],
  ['b2gpigm', '43916-6', 'β2GPI IgM', 'Beta-2 glycoprotein I antibodies (IgM)', 'Beeta-2-glükoproteiin I vastane IgM', 'B2GP1 IgM'],
];

export const immunologyTests = Object.fromEntries(screens.map(([id, , shortLabel, label]) =>
  [id, { id, label, shortLabel, unit: '', group: 'immunology', report: true, qualitative: true }]));
export const immunologyCodes = Object.fromEntries(screens.map(([id, code]) => [id, code]));
export const immunologyLabels = Object.fromEntries(screens.map(([, , , en, et]) => [en, et]));
export const immunologyTerms = Object.fromEntries(screens.map(([id, code, , , et, ...terms]) => [id, [code, et, ...terms]]));
