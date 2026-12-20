// R9 infection control, microbiology, oncology, radiotherapy (demo) and pathology: catalogues and rules shared by the browser and the API.
// Breakpoints, reference ranges and protocols here are demo values, not clinical guidance.
import { tests, getDemoNow, addDays, tallinnDate } from './model.js';
import { ageOn } from './adt.js';
import { perinatalReference } from './perinatal.js';
import { allows } from './permissions.js';
import { isAdmin } from './care-teams.js';
import { emergencyAreaFor } from './wards.js';

export const canRecordInfection = user => allows(user, 'editPatient');
// Looking back across ward assignments is limited to infection-control staff.
// Every named result also requires the viewer's ordinary chart access.
export const canReviewRoomHistory = user => canRecordInfection(user) && !user?.supervised && !user?.supportRole
  && ['Infection control', 'Infectious diseases'].includes(user?.specialty);
export const canTreat = user => allows(user, 'diagnose');
export const isLaboratory = user => user?.role === 'laboratory';

// ---- Microbiology ----
export const materials = ['Blood culture', 'Urine', 'Peritoneal dialysis effluent', 'Wound swab', 'Sputum', 'Stool', 'Catheter tip', 'Tissue or pus', 'Nasal screening swab', 'Rectal screening swab'];
const screening = material => /screening/.test(material);
export const growthQuantities = ['Scant growth', 'Moderate growth', 'Heavy growth'];
export const organisms = [
  { id: 'saur', label: 'Staphylococcus aureus', panel: ['oxa', 'cli', 'sxt', 'cip', 'van', 'lzd', 'rif', 'dox'] },
  // SIM12 4L1: ertapenem, amikacin and fosfomycin are reported for ESBL step-down choices.
  { id: 'ecoli', label: 'Escherichia coli', panel: ['amp', 'cxm', 'cro', 'tzp', 'etp', 'mem', 'cip', 'gen', 'amk', 'sxt', 'nit', 'fos'] },
  { id: 'kpne', label: 'Klebsiella pneumoniae', panel: ['cxm', 'cro', 'tzp', 'etp', 'mem', 'cip', 'gen', 'amk', 'sxt', 'fos'] },
  { id: 'paer', label: 'Pseudomonas aeruginosa', panel: ['tzp', 'mem', 'cip', 'gen', 'amk'] },
  { id: 'efcm', label: 'Enterococcus faecium', panel: ['amp', 'van', 'lzd', 'nit'] },
  { id: 'efcl', label: 'Enterococcus faecalis', panel: ['amp', 'van', 'lzd', 'nit'] },
  { id: 'cdif', label: 'Clostridioides difficile', panel: [] },
  // SIM16: secondary bacterial pneumonia and the usual blood culture contaminant.
  { id: 'spne', label: 'Streptococcus pneumoniae', panel: ['amp', 'cro', 'cxm', 'dox', 'sxt', 'van', 'lzd'] },
  { id: 'hinf', label: 'Haemophilus influenzae', panel: ['amp', 'cxm', 'cro', 'dox', 'sxt'] },
  { id: 'cons', label: 'Coagulase-negative staphylococci', panel: ['oxa', 'sxt', 'dox', 'van', 'lzd'] },
  { id: 'sepi', label: 'Staphylococcus epidermidis', panel: ['oxa', 'sxt', 'dox', 'van', 'lzd'] },
];
// LM6/M2: the Gram stain finding, a preliminary report on its own; LT2: C. difficile GDH, toxin and PCR results.
export const gramFindings = ['Gram-positive cocci in clusters', 'Gram-positive cocci in chains', 'Gram-positive rods', 'Gram-negative rods', 'Gram-negative cocci', 'Yeasts', 'No organisms seen'];
export const cdiffTests = [['gdh', 'GDH antigen'], ['toxin', 'Toxin A/B'], ['pcr', 'Toxin gene PCR']];
export const cdiffResults = ['Positive', 'Negative'];
// Demo breakpoints in mg/L: S when MIC ≤ s, R when MIC > r, otherwise I.
export const antibiotics = [
  { id: 'amp', label: 'Ampicillin', s: 8, r: 8 }, { id: 'oxa', label: 'Oxacillin', s: 2, r: 2 }, { id: 'cxm', label: 'Cefuroxime', s: 8, r: 8 },
  { id: 'cro', label: 'Ceftriaxone', s: 1, r: 2 }, { id: 'tzp', label: 'Piperacillin-tazobactam', s: 8, r: 16 }, { id: 'mem', label: 'Meropenem', s: 2, r: 8 },
  { id: 'cip', label: 'Ciprofloxacin', s: 0.25, r: 0.5 }, { id: 'gen', label: 'Gentamicin', s: 2, r: 2 }, { id: 'van', label: 'Vancomycin', s: 2, r: 4 },
  { id: 'cli', label: 'Clindamycin', s: 0.25, r: 0.5 }, { id: 'lzd', label: 'Linezolid', s: 4, r: 4 }, { id: 'sxt', label: 'Trimethoprim-sulfamethoxazole', s: 2, r: 4 },
  { id: 'nit', label: 'Nitrofurantoin', s: 64, r: 64 }, { id: 'rif', label: 'Rifampicin', s: 0.06, r: 0.06 }, { id: 'dox', label: 'Doxycycline', s: 1, r: 2 },
  { id: 'etp', label: 'Ertapenem', s: 0.5, r: 0.5 }, { id: 'amk', label: 'Amikacin', s: 8, r: 8 }, { id: 'fos', label: 'Fosfomycin', s: 8, r: 8 },
];
export const interpretations = ['S', 'I', 'R'];
export const microTest = id => tests[id]?.micro === true;
export function interpret(antibioticId, mic) {
  const drug = antibiotics.find(item => item.id === antibioticId);
  return mic <= drug.s ? 'S' : mic > drug.r ? 'R' : 'I';
}
// Alert organisms (multidrug resistance or C. difficile) from the organism and its susceptibility.
export function alertsFor(isolate) {
  const sir = id => isolate.susceptibility?.[id]?.sir, enterobacter = ['ecoli', 'kpne'].includes(isolate.organismId);
  return [
    isolate.organismId === 'saur' && sir('oxa') === 'R' && 'mrsa',
    enterobacter && sir('mem') === 'R' && 'cpe',
    enterobacter && sir('cro') === 'R' && sir('mem') !== 'R' && 'esbl',
    ['efcm', 'efcl'].includes(isolate.organismId) && sir('van') === 'R' && 'vre',
    isolate.organismId === 'cdif' && 'cdiff',
  ].filter(Boolean);
}
// Validates a culture report; complete (release) needs a material and growth or no growth. Per antibiotic the laboratory
// enters an MIC (S/I/R from the breakpoints) or an S/I/R without MIC; a blank antibiotic was not tested.
// Growth without an identified organism, or an organism without any susceptibility yet, is a preliminary report:
// releasing it needs the finding in the comment (e.g. "Gram-positive cocci in clusters, identification to follow").
export function draftMicro(input, complete = false, assayOnly = false) {
  const micro = input?.micro;
  if (!micro || typeof micro !== 'object' || Array.isArray(micro) || input.values !== undefined || input.report !== undefined || Object.keys(micro).some(key => !['material', 'growth', 'organisms', 'comment', 'gram', 'cdiff', 'positiveSets', 'timeToPositivity', 'final'].includes(key)) || typeof (micro.final ?? false) !== 'boolean') throw new Error('Enter the culture result.');
  // SIM12 3L1: a positive blood culture's time to positivity in hours (port vs peripheral set: catheter-related infection).
  const ttp = micro.timeToPositivity ?? null;
  if (ttp !== null && (typeof ttp !== 'number' || !Number.isFinite(ttp) || ttp <= 0 || ttp > 168 || micro.growth !== true || micro.material !== 'Blood culture')) throw new Error('Enter the time to positivity of a positive blood culture in hours (up to 168).');
  // A multi-set blood culture reports how many sets grew ("1/2"): one positive set of two suggests a contaminant.
  const sets = /^([1-4])\/([1-4])$/.exec(micro.positiveSets || '');
  if (micro.positiveSets && (!sets || +sets[1] > +sets[2] || micro.growth !== true)) throw new Error('Choose how many blood culture sets grew.');
  if (![undefined, null, ''].includes(micro.gram) && !gramFindings.includes(micro.gram)) throw new Error('Choose the Gram stain finding from the list.');
  const cdiff = micro.cdiff && typeof micro.cdiff === 'object' && !Array.isArray(micro.cdiff) ? Object.fromEntries(Object.entries(micro.cdiff).filter(([, value]) => value)) : micro.cdiff ? null : {};
  if (!cdiff || Object.entries(cdiff).some(([key, value]) => !cdiffTests.some(([id]) => id === key) || !cdiffResults.includes(value))) throw new Error('Choose positive or negative for each C. difficile test.');
  if (!materials.includes(micro.material)) throw new Error('Choose the specimen material.');
  // A dedicated stool assay has no culture result. Retain the culture path for older,
  // combined reports, but never turn an absent culture into a negative one.
  if (assayOnly) {
    if (micro.growth != null || micro.material !== 'Stool' || micro.gram || micro.positiveSets || ttp !== null ||
        (micro.organisms !== undefined && (!Array.isArray(micro.organisms) || micro.organisms.length))) {
      throw new Error('Enter only stool assay findings for this order.');
    }
    if (complete && !cdiff.toxin && !cdiff.pcr) throw new Error('Enter the toxin A/B or toxin gene PCR result.');
  } else if (typeof micro.growth !== 'boolean' && (complete || micro.growth !== null)) throw new Error('Choose growth or no growth.');
  // A positive toxin or PCR is a C. difficile finding: the organism is listed so alerts and the register follow.
  const toxigenic = cdiff.toxin === 'Positive' || cdiff.pcr === 'Positive';
  const given = micro.growth === false ? [] : micro.organisms ?? [];
  const list = toxigenic && (assayOnly || micro.growth === true) && Array.isArray(given) && !given.some(entry => entry?.organismId === 'cdif') ? [...given, { organismId: 'cdif' }] : given;
  if (!Array.isArray(list) || list.length > 3) throw new Error('Enter up to three organisms.');
  const seen = new Set(), organismsOut = list.map(entry => {
    const organism = organisms.find(item => item.id === entry?.organismId);
    if (!organism || seen.has(organism.id)) throw new Error('Choose each organism once from the list.');
    seen.add(organism.id);
    // Blank amount = not quantified (toxin/PCR tests, positive blood culture bottles).
    if (![undefined, null, ''].includes(entry.quantity) && !growthQuantities.includes(entry.quantity)) throw new Error('Choose the amount of growth.');
    const mics = entry.mic || {}, sirs = entry.sir || {};
    // Unknown keys (e.g. the stored `susceptibility` sent back) would otherwise be dropped without a word.
    const field = Object.keys(entry).find(key => !['organismId', 'quantity', 'mic', 'sir'].includes(key));
    if (field) throw new Error(`Enter MIC (mic) and S/I/R (sir) values only, not ${field}.`);
    if ([mics, sirs].some(given => typeof given !== 'object' || Array.isArray(given))) throw new Error('Enter MIC values only for the tested antibiotics.');
    const untested = [...Object.keys(mics), ...Object.keys(sirs)].find(id => !organism.panel.includes(id));
    if (untested) throw new Error(`Enter MIC values only for the tested antibiotics: ${antibiotics.find(item => item.id === untested)?.label || untested} is not tested for ${organism.label}.`);
    const susceptibility = {};
    for (const id of organism.panel) {
      const mic = mics[id], sir = sirs[id];
      if (mic != null) {
        if (typeof mic !== 'number' || !Number.isFinite(mic) || mic <= 0 || mic > 1024) throw new Error('Enter MIC values from 0.001 to 1024 mg/L.');
        if (sir != null) throw new Error('Enter an MIC or an interpretation for each antibiotic, not both.');
        susceptibility[id] = { mic, sir: interpret(id, mic) };
      } else if (sir != null) {
        if (!interpretations.includes(sir)) throw new Error('Choose S, I or R.');
        susceptibility[id] = { sir };
      }
    }
    return { organismId: organism.id, ...(entry.quantity ? { quantity: entry.quantity } : {}), susceptibility };
  });
  const comment = micro.comment === undefined ? '' : micro.comment;
  if (typeof comment !== 'string' || comment.length > 500) throw new Error('The comment can contain up to 500 characters.');
  // 3f: the laboratory may finalise an identified organism without susceptibility (e.g. a contaminant); growth without an organism stays preliminary.
  if (micro.final === true && micro.growth === true && !organismsOut.length) throw new Error('Identify the organism before releasing the final report.');
  const preliminary = micro.final !== true && micro.growth === true && (!organismsOut.length || organismsOut.some(entry => organisms.find(item => item.id === entry.organismId).panel.length && !Object.keys(entry.susceptibility).length));
  if (complete && preliminary && !comment.trim() && !micro.gram) throw new Error('Enter the organism and susceptibility, the Gram stain finding, or describe the preliminary finding in the comment.');
  return { micro: { material: micro.material, growth: assayOnly ? null : micro.growth, organisms: organismsOut, ...(micro.gram ? { gram: micro.gram } : {}), ...(sets ? { positiveSets: micro.positiveSets } : {}), ...(ttp !== null ? { timeToPositivity: ttp } : {}), ...(Object.keys(cdiff).length ? { cdiff } : {}), ...(comment.trim() ? { comment: comment.trim() } : {}), ...(preliminary ? { preliminary: true } : {}) } };
}

const culture = (id, patientId, encounterId, time, ward, material, found) => ({
  id, patientId, encounterId, time, ward, label: 'Bacterial culture and susceptibility', status: 'Released', version: 1, amendments: [], releasedBy: 'Anneli Kõiv', releasedAt: new Date(Date.parse(time) + 2 * 86400000).toISOString(), seeded: true,
  micro: { material, growth: found.length > 0, organisms: found.map(([organismId, quantity, mic]) => ({ organismId, quantity, susceptibility: Object.fromEntries(Object.entries(mic).map(([drug, value]) => [drug, { mic: value, sir: interpret(drug, value) }])) })) },
});
// Fictional earlier cultures, so the register, alerts, statistics and the cumulative antibiogram have data.
export const seedCultures = [
  culture('MB-SEED-1', 'DEMO-2048', 'previous', '2026-09-11T09:00:00+03:00', 'Ward 4B', 'Urine', [['ecoli', 'Heavy growth', { amp: 4, cxm: 4, cro: 0.5, tzp: 2, mem: 0.03, cip: 0.06, gen: 1, sxt: 1, nit: 16 }]]),
  culture('MB-SEED-2', 'DEMO-2051', 'current', '2026-11-27T09:00:00+02:00', 'Ward 4B', 'Nasal screening swab', [['saur', 'Moderate growth', { oxa: 8, cli: 0.12, sxt: 1, cip: 1, van: 1, lzd: 2 }]]),
  culture('MB-SEED-3', 'DEMO-2051', 'current', '2026-11-30T07:00:00+02:00', 'Ward 4B', 'Urine', [['efcl', 'Moderate growth', { amp: 2, van: 1, lzd: 2, nit: 16 }]]),
  culture('MB-SEED-4', 'DEMO-2048', 'current', '2026-12-04T09:00:00+02:00', 'Ward 4B', 'Blood culture', [['ecoli', 'Scant growth', { amp: 32, cxm: 32, cro: 8, tzp: 4, mem: 0.06, cip: 2, gen: 1, sxt: 8, nit: 16 }]]),
  culture('MB-SEED-5', 'DEMO-2048', 'current', '2026-11-18T08:30:00+02:00', 'ICU', 'Urine', []),
  culture('MB-SEED-6', 'DEMO-2048', 'current', '2026-11-17T21:45:00+02:00', 'Ward 4B', 'Blood culture', []),
];
// SIM16: a positive local PCR of a register agent (influenza) is a detection with that agent as its alert, without an organism.
const detectionsOf = row => Object.entries(row.qualitative || {}).filter(([id, value]) => tests[id]?.agentId && value === 'Positive').map(([testId]) => ({ id: `${row.id}#${testId}`, resultId: row.id, patientId: row.patientId, encounterId: row.encounterId, time: row.time, ward: row.ward || '', material: tests[testId].specimen, testId, alerts: [tests[testId].agentId] }));
// Released culture results (seeded plus entered) flattened to isolates with their alerts, plus positive PCR detections.
export function isolatesFrom(rows) {
  return rows.filter(row => (row.micro || row.qualitative) && ['Released', 'Amended'].includes(row.status)).flatMap(row => row.micro ? row.micro.organisms.map((entry, index) => {
    const isolate = { id: `${row.id}#${index}`, resultId: row.id, patientId: row.patientId, encounterId: row.encounterId, time: row.time, ward: row.ward || '', material: row.micro.material, ...entry };
    return { ...isolate, alerts: alertsFor(isolate) };
  }) : detectionsOf(row)).sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
}
const quantile = (values, q) => { const sorted = values.toSorted((a, b) => a - b); return sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] : null; };
// Cumulative antibiogram: first isolate per patient and organism in the period, %S, MIC50 and MIC90 per antibiotic.
export function antibiogram(isolates, { from = '0000', to = '9999', ward = '' } = {}) {
  const first = new Map();
  for (const item of isolates.toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time))) {
    const day = tallinnDate(item.time);
    if (day < from || day > to || (ward && item.ward !== ward)) continue;
    const key = `${item.patientId}|${item.organismId}`;
    if (!first.has(key)) first.set(key, item);
  }
  const chosen = [...first.values()];
  return organisms.map(organism => {
    const own = chosen.filter(item => item.organismId === organism.id);
    const drugs = organism.panel.map(id => {
      const tested = own.map(item => item.susceptibility[id]).filter(Boolean), mics = tested.map(item => item.mic).filter(Number.isFinite);
      const count = sir => tested.filter(item => item.sir === sir).length;
      return { id, tested: tested.length, S: count('S'), I: count('I'), R: count('R'), percentS: tested.length ? Math.round(count('S') / tested.length * 100) : null, mic50: quantile(mics, 0.5), mic90: quantile(mics, 0.9) };
    });
    return { organism, isolates: own.length, alerts: own.filter(item => item.alerts.length).length, drugs };
  }).filter(row => row.isolates);
}
// Prevalence: isolates and patients per organism and ward in the period.
export function prevalence(isolates, { from = '0000', to = '9999' } = {}) {
  const rows = new Map();
  for (const item of isolates) {
    const day = tallinnDate(item.time);
    if (day < from || day > to) continue;
    const key = `${item.organismId}|${item.ward}`, row = rows.get(key) || { organismId: item.organismId, ward: item.ward, isolates: 0, patients: new Set(), alerts: 0 };
    row.isolates++; row.patients.add(item.patientId); if (item.alerts.length) row.alerts++;
    rows.set(key, row);
  }
  return [...rows.values()].map(row => ({ ...row, patients: row.patients.size })).sort((a, b) => b.isolates - a.isolates || a.ward.localeCompare(b.ward));
}

// ---- Infection and carrier register, isolation ----
export const agents = [
  { id: 'mrsa', label: 'MRSA', isolation: 'Contact' },
  { id: 'esbl', label: 'ESBL-producing Enterobacterales', short: 'ESBL', isolation: 'Contact' },
  { id: 'cpe', label: 'Carbapenemase-producing Enterobacterales', short: 'CPE', isolation: 'Contact' },
  { id: 'vre', label: 'VRE', isolation: 'Contact' },
  { id: 'cdiff', label: 'Clostridioides difficile', short: 'C. difficile', isolation: 'Enteric' },
  { id: 'noro', label: 'Norovirus', isolation: 'Enteric' },
  { id: 'influenza', label: 'Influenza', isolation: 'Contact and droplet' },
  { id: 'covid', label: 'COVID-19', isolation: 'Droplet' },
  { id: 'tb', label: 'Pulmonary tuberculosis', short: 'TB', isolation: 'Airborne' },
];
export const isolationTypes = ['Contact', 'Enteric', 'Droplet', 'Contact and droplet', 'Airborne', 'Protective', 'None'];
// Ordered: a later status replaces an earlier one for the same agent (exposed contact → suspected → carrier → infection).
// SIM16: an exposed contact (e.g. a roommate of an influenza patient) is watched under precautions until the incubation period ends.
export const statusKinds = ['Exposed contact', 'Suspected', 'Carrier', 'Infection'];
export const agentLabel = id => agents.find(item => item.id === id)?.label || id;
// The patient header names organisms by their short name (MRSA, ESBL, CPE); the full name is in its tooltip and dialog.
export const agentShort = id => agents.find(item => item.id === id)?.short || agentLabel(id);
const isTime = value => typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z'));
// Free text; the label names the field in the error, which translates through a locale template.
const plain = (value, label, max, required = true) => {
  if ((value === undefined || value === null || value === '') && !required) return '';
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value) || (required && !value.trim())) throw new Error(`Fill in “${label}” (up to ${max} characters).`);
  return value.trim();
};
// A register entry: agent, suspected, carrier or infection, isolation type and period; now bounds the start.
// First detection may be a year, month or day (carriers often report "MRSA since spring 2025").
export function draftInfection(input, now = getDemoNow()) {
  if (!agents.some(item => item.id === input?.agentId)) throw new Error('Choose the infectious agent.');
  if (!statusKinds.includes(input.kind)) throw new Error('Choose carrier or infection.');
  if (!isolationTypes.includes(input.isolation)) throw new Error('Choose an isolation type.');
  if (!isTime(input.from) || Date.parse(input.from) > Date.parse(now)) throw new Error('Choose a start time that is not in the future.');
  if (input.to !== undefined && input.to !== null && (!isTime(input.to) || Date.parse(input.to) <= Date.parse(input.from))) throw new Error('The end must be after the start.');
  const first = input.firstDetected ?? '';
  if (first !== '' && (typeof first !== 'string' || !/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(first) || !isDate(first.padEnd(10, '-01')) || first > tallinnDate(now))) throw new Error('Enter the first detection as a year, month or date that is not in the future.');
  return { agentId: input.agentId, kind: input.kind, isolation: input.isolation, from: new Date(input.from).toISOString(), to: input.to ? new Date(input.to).toISOString() : null, note: plain(input.note, 'Note', 300, false), sites: plain(input.sites, 'Carriage sites', 120, false), firstDetected: first, sourceResultId: typeof input.sourceResultId === 'string' ? input.sourceResultId.slice(0, 80) : null };
}
// The entry still open for the same agent that a new entry of a later status replaces (null when none).
export const replacedEntry = (rows, patientId, entry) => rows.find(row => row.type === 'infection' && row.patientId === patientId && row.agentId === entry.agentId && row.status === 'Active' && !row.to && statusKinds.indexOf(row.kind) < statusKinds.indexOf(entry.kind)) || null;
// An alert isolate is covered by an entry from that result, or by an open entry for the agent that already records
// infection; for a clinical (non-screening) isolate a suspected or carrier entry alone still asks for the change to infection.
export const registerCovers = (row, isolate) => row.type === 'infection' && row.patientId === isolate.patientId && row.status === 'Active' && (row.sourceResultId === isolate.resultId || (isolate.alerts.includes(row.agentId) && (!row.to || Date.parse(row.to) > Date.parse(isolate.time)) && (row.kind === 'Infection' || screening(isolate.material) && row.kind === 'Carrier')));
// Alert organisms newly released on a culture: a high-priority review task each for the responsible doctor and infection control.
export function alertOrganismTasks(result, before, assigneeIds, time) {
  const earlier = new Set(isolatesFrom(before ? [before] : []).flatMap(item => item.alerts));
  const fresh = [...new Set(isolatesFrom([result]).flatMap(item => item.alerts))].filter(id => !earlier.has(id));
  if (!fresh.length) return [];
  const body = `${isolatesFrom([result])[0].material}: ${fresh.map(agentLabel).join(', ')}`;
  return [...new Set(assigneeIds.filter(Boolean))].map(assignedTo => ({ id: `TASK-ALERT-${result.id}-${result.version}-${assignedTo}`, patientId: result.patientId, assignedTo, kind: 'review', label: 'Alert organism: check isolation and the infection register', body, resultId: result.id, priority: 'High', status: 'open', createdAt: time, dueAt: time, version: 1 }));
}
// SIM16 1c: a registered exposed contact is a work item for the contact's own doctor and nurse, so their ward watches for symptoms.
// The TASK-ALERT- prefix lets nurses close it, like the alert-organism item.
export const exposedContactTasks = (entry, assigneeIds, time) => [...new Set(assigneeIds.filter(Boolean))].map(assignedTo => ({ id: `TASK-ALERT-${entry.id}-${assignedTo}`, patientId: entry.patientId, assignedTo, kind: 'review', label: 'Exposed contact: watch for symptoms and check isolation', body: [agentLabel(entry.agentId), entry.note].filter(Boolean).join(' · '), priority: 'High', status: 'open', createdAt: time, dueAt: time, version: 1 }));
const activeAt = (row, at) => row.status !== 'Entered in error' && Date.parse(row.from) <= Date.parse(at) && (!row.to || Date.parse(row.to) > Date.parse(at));
export const activeInfections = (patientId, rows, at = getDemoNow()) => rows.filter(row => row.kind && row.type === 'infection' && row.patientId === patientId && activeAt(row, at));
// A contact entry alone establishes neither carrier status nor an isolation order.
export const carrierScreeningDue = (row, stay, cultures) => row.kind === 'Carrier' && row.isolation !== 'None'
  && !cultures.some(item => item.patientId === row.patientId && /screening/i.test(item.micro?.material) && Date.parse(item.time) >= Date.parse(stay.start));
// For r4's general isolation flag: the active isolation entries of a patient ([] when none).
export const activeIsolation = (patientId, rows, at = getDemoNow()) => activeInfections(patientId, rows, at).filter(row => row.isolation !== 'None').map(row => ({ id: row.id, agentId: row.agentId, agent: agentLabel(row.agentId), isolation: row.isolation, from: row.from, to: row.to }));

// SIM16 contact tracing: the patients sharing the index patient's room now (a ward room's beds share the prefix of their
// name, 17-1 and 17-2; in the emergency department the treatment area). Earlier contacts (a bay before admission) are added by hand.
// shortcut: no bed occupancy history is read; use the location audit if contacts from earlier rooms should be listed too.
export function roomContacts(patientId, records, edBeds = []) {
  const place = records.find(item => item.patient.id === patientId)?.patient.location || {};
  const room = bed => String(bed).replace(/^bed\s*/i, '').split('-')[0], area = bay => emergencyAreaFor(bay, edBeds)?.id;
  // ED isolation rooms are single side rooms, not a shared area.
  const shares = other => place.setting === 'Emergency' ? other.setting === 'Emergency' && Boolean(place.bay && other.bay) && ![undefined, 'isolation'].includes(area(place.bay)) && area(other.bay) === area(place.bay)
    : place.setting === 'Inpatient' && Boolean(place.bed && other.bed) && other.setting === 'Inpatient' && other.ward === place.ward && room(other.bed) === room(place.bed);
  return records.filter(record => !record.restricted && record.patient.id !== patientId && shares(record.patient.location || {}));
}
// ---- Hospital-acquired infections (ECDC-style surveillance) ----
export const haiTypes = ['Bloodstream infection', 'Urinary tract infection', 'Pneumonia', 'Surgical site infection', 'C. difficile infection'];
export const haiDevices = ['None', 'Central venous catheter', 'Urinary catheter', 'Ventilator', 'Surgical procedure'];
const haiTypeFor = isolate => isolate.organismId === 'cdif' ? 'C. difficile infection' : { 'Blood culture': 'Bloodstream infection', Urine: 'Urinary tract infection', Sputum: 'Pneumonia', 'Wound swab': 'Surgical site infection' }[isolate.material];
// Rule: a clinical (non-screening) isolate taken 48 h or more after the inpatient admission began proposes a case.
export function haiCandidates(isolates, records, cases = []) {
  return isolates.filter(isolate => !screening(isolate.material) && haiTypeFor(isolate) && !cases.some(item => item.isolateId === isolate.id)).flatMap(isolate => {
    const encounter = records.find(record => record.patient.id === isolate.patientId)?.encounters.find(item => item.id === isolate.encounterId);
    const hours = encounter?.type === 'Inpatient' ? (Date.parse(isolate.time) - Date.parse(encounter.start)) / 3600000 : -1;
    return hours >= 48 ? [{ isolate, type: haiTypeFor(isolate), hours: Math.floor(hours) }] : [];
  });
}
export function draftHai(input, now = getDemoNow()) {
  if (!haiTypes.includes(input?.type)) throw new Error('Choose the infection type.');
  if (!haiDevices.includes(input.device)) throw new Error('Choose the device association.');
  if (!isDate(input.onset) || input.onset > tallinnDate(now)) throw new Error('Choose an onset date that is not in the future.');
  if (!['Confirmed', 'Rejected'].includes(input.decision)) throw new Error('Confirm or reject the case.');
  return { infectionType: input.type, device: input.device, onset: input.onset, decision: input.decision, isolateId: typeof input.isolateId === 'string' ? input.isolateId.slice(0, 80) : null, note: plain(input.note, 'Note', 300, false) };
}
// Confirmed cases per ward and month with device-associated counts.
export function haiSummary(cases) {
  const rows = new Map();
  for (const item of cases.filter(row => row.decision === 'Confirmed')) {
    const key = `${item.ward}|${item.onset.slice(0, 7)}`, row = rows.get(key) || { ward: item.ward, month: item.onset.slice(0, 7), cases: 0, deviceAssociated: 0, types: {} };
    row.cases++; if (item.device !== 'None') row.deviceAssociated++; row.types[item.infectionType] = (row.types[item.infectionType] || 0) + 1;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.month.localeCompare(a.month) || a.ward.localeCompare(b.ward));
}

// ---- Notifiable communicable diseases (Health Board, demo) ----
export const notifiableDiseases = [
  { code: 'A02.0', label: 'Salmonella enteritis' }, { code: 'A04.7', label: 'Enterocolitis due to Clostridioides difficile' }, { code: 'A08.1', label: 'Acute gastroenteropathy due to norovirus' },
  { code: 'A15.0', label: 'Tuberculosis of lung' }, { code: 'A39.0', label: 'Meningococcal meningitis' }, { code: 'B16.9', label: 'Acute hepatitis B' },
  { code: 'J10.1', label: 'Influenza with other respiratory manifestations, virus identified' }, { code: 'U07.1', label: 'COVID-19, virus identified' },
];
// A saved notifiable diagnosis remains on the worklist until an accepted notification exists.
export const notificationCandidates = (records, rows = []) => records.flatMap(record => (record.diagnoses || []).filter(diagnosis => diagnosis.status !== 'Entered in error' && notifiableDiseases.some(disease => disease.code === diagnosis.code) && !rows.some(row => row.type === 'notification' && row.patientId === record.patient.id && row.code === diagnosis.code && row.status === 'Accepted')).map(diagnosis => ({ ...diagnosis, patientId: record.patient.id })));
export function draftNotification(input, now = getDemoNow()) {
  if (!notifiableDiseases.some(item => item.code === input?.code)) throw new Error('Choose a notifiable disease.');
  if (!isDate(input.onset) || input.onset > tallinnDate(now)) throw new Error('Choose an onset date that is not in the future.');
  if (!['Confirmed', 'Probable', 'Suspected'].includes(input.certainty)) throw new Error('Choose how certain the diagnosis is.');
  return { code: input.code, onset: input.onset, certainty: input.certainty, source: plain(input.source, 'Probable source', 300, false) };
}
// Mock answer of a national register (Health Board TA-, cancer registry VR-): a report without a valid personal code is refused.
export const healthBoardAnswer = (patient, sequence, prefix = 'TA', now = getDemoNow()) => /^\d{11}$/.test(patient.personalCode || '')
  ? { status: 'Accepted', reference: `${prefix}-${tallinnDate(now).slice(0, 4)}-${String(sequence).padStart(5, '0')}` }
  : { status: 'Rejected', error: 'The register needs a valid personal identification code.' };

// ---- Prevention of infections in high-risk patients ----
export const preventionBundle = ['Hand hygiene checked at the bedside', 'Daily chlorhexidine wash', 'Need for each invasive device reviewed', 'Screening swabs for MRSA and CPE taken', 'Single room or cohorting arranged'];
// Reasons a patient is at high risk: intensive care, immunosuppression or planned and active chemotherapy.
export function highRiskReasons(record, courses = []) {
  const reasons = [];
  if (/^(ICU|Intensive)/i.test(record.patient.location?.ward || '')) reasons.push('Intensive care');
  const text = [...(record.patient.conditions || []), ...(record.diagnoses || []).filter(item => item.status === 'Active').map(item => item.code)].join(' ');
  if (/immunosupp|neutropen|transplant|D70|Z94/i.test(text)) reasons.push('Immunosuppression');
  if (courses.some(item => item.patientId === record.patient.id && ['Planned', 'Active'].includes(item.status))) reasons.push('Planned or active chemotherapy');
  return record.patient.location?.setting === 'Inpatient' ? reasons : [];
}

// ---- Oncology and haematology ----
export const oncologyCodes = [
  { code: 'C34.1', label: 'Malignant neoplasm of upper lobe, bronchus or lung', board: 'thoracic' }, { code: 'C18.7', label: 'Malignant neoplasm of sigmoid colon', board: 'gi' },
  { code: 'C50.4', label: 'Malignant neoplasm of upper-outer quadrant of breast', board: 'breast' }, { code: 'C61', label: 'Malignant neoplasm of prostate', board: 'urology' },
  { code: 'C67.9', label: 'Malignant neoplasm of bladder, unspecified', board: 'urology' }, { code: 'C83.3', label: 'Diffuse large B-cell lymphoma', board: 'haematology' },
  { code: 'C92.0', label: 'Acute myeloblastic leukaemia', board: 'haematology' },
];
export const tnmValues = { t: ['TX', 'T0', 'Tis', 'T1', 'T1a', 'T1b', 'T1c', 'T2', 'T2a', 'T2b', 'T3', 'T4'], n: ['NX', 'N0', 'N1', 'N2', 'N3'], m: ['M0', 'M1', 'M1a', 'M1b', 'M1c'] };
export const stageGroups = ['0', 'I', 'IA', 'IB', 'II', 'IIA', 'IIB', 'III', 'IIIA', 'IIIB', 'IIIC', 'IV', 'IVA', 'IVB', 'Not applicable'];
export const tnmBases = ['Clinical', 'Pathological'];
export const tnmText = row => `${row.basis === 'Pathological' ? 'p' : 'c'}${row.t} ${row.basis === 'Pathological' ? 'p' : 'c'}${row.n} ${row.m}`;
export const ecogGrades = ['Fully active', 'Restricted in strenuous activity', 'Ambulatory and capable of self-care, up more than half of waking hours', 'Capable of only limited self-care', 'Completely disabled', 'Dead'];
export const karnofskyScores = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10, 0];
export const boards = [
  { id: 'thoracic', label: 'Thoracic tumour board', weekday: 2 }, { id: 'urology', label: 'Urological tumour board', weekday: 3 },
  { id: 'gi', label: 'Gastrointestinal tumour board', weekday: 4 }, { id: 'breast', label: 'Breast tumour board', weekday: 1 }, { id: 'haematology', label: 'Haematological tumour board', weekday: 5 },
];
// Next meeting day of a board (14:00 local) after a time.
export function nextMeeting(boardId, after = getDemoNow()) {
  const board = boards.find(item => item.id === boardId);
  let day = addDays(tallinnDate(after), 1);
  while (new Date(day + 'T12:00:00Z').getUTCDay() !== board.weekday) day = addDays(day, 1);
  return `${day}T14:00:00+02:00`;
}
export const treatmentOptions = ['Surgery', 'Chemotherapy', 'Radiotherapy', 'Chemoradiotherapy', 'Immunotherapy', 'Hormone therapy', 'Active surveillance', 'Best supportive care'];
export const pathwayStatuses = ['Pending', 'Done', 'Not needed'];
export function draftStaging(input, now = getDemoNow()) {
  if (!oncologyCodes.some(item => item.code === input?.code)) throw new Error('Choose the cancer diagnosis.');
  if (!tnmBases.includes(input.basis)) throw new Error('Choose clinical or pathological staging.');
  for (const key of ['t', 'n', 'm']) if (!tnmValues[key].includes(input[key])) throw new Error('Choose T, N and M.');
  if (!stageGroups.includes(input.stage)) throw new Error('Choose the stage group.');
  if (!isDate(input.date) || input.date > tallinnDate(now)) throw new Error('Choose a staging date that is not in the future.');
  return { code: input.code, basis: input.basis, t: input.t, n: input.n, m: input.m, stage: input.stage, edition: 'TNM 8', date: input.date };
}
export function draftPerformance(input, now = getDemoNow()) {
  if (!['ECOG', 'Karnofsky'].includes(input?.scale)) throw new Error('Choose ECOG or Karnofsky.');
  const valid = input.scale === 'ECOG' ? Number.isInteger(input.score) && input.score >= 0 && input.score <= 5 : karnofskyScores.includes(input.score);
  if (!valid) throw new Error('Choose a score on the scale.');
  if (!isTime(input.time) || Date.parse(input.time) > Date.parse(now)) throw new Error('Choose a time that is not in the future.');
  return { scale: input.scale, score: input.score, time: new Date(input.time).toISOString() };
}
export function draftBoardReferral(input) {
  if (!boards.some(item => item.id === input?.boardId)) throw new Error('Choose the tumour board.');
  return { boardId: input.boardId, question: plain(input.question, 'Question for the board', 500) };
}
// RT prescription data sent to the radiotherapy systems (demo).
export const linacs = ['Linac 1', 'Linac 2'];
export const rtTechniques = ['VMAT', 'IMRT', 'SBRT', '3D conformal'];
export const rtImaging = ['Planning CT', 'Planning CT and MRI'];
export function draftRadiotherapy(input, now = getDemoNow()) {
  if (!input || typeof input !== 'object') throw new Error('Enter the radiotherapy prescription.');
  const { site, doseGy, fractions, technique, imaging, linac, start } = input;
  if (!Number.isFinite(doseGy) || doseGy < 1 || doseGy > 80) throw new Error('Enter a total dose from 1 to 80 Gy.');
  if (!Number.isInteger(fractions) || fractions < 1 || fractions > 40) throw new Error('Enter 1 to 40 fractions.');
  if (!rtTechniques.includes(technique) || !rtImaging.includes(imaging) || !linacs.includes(linac)) throw new Error('Choose the technique, planning imaging and treatment machine.');
  if (!isDate(start) || start < tallinnDate(now)) throw new Error('Choose a start date from today.');
  return { site: plain(site, 'Target site', 100), doseGy, fractions, technique, imaging, linac, start };
}
export function draftDecision(input, now = getDemoNow()) {
  const treatments = input?.treatments;
  if (!Array.isArray(treatments) || !treatments.length || treatments.some(item => !treatmentOptions.includes(item)) || new Set(treatments).size !== treatments.length) throw new Error('Choose at least one treatment.');
  const radiotherapy = treatments.some(item => /Radiotherapy|Chemoradiotherapy/.test(item));
  if (!radiotherapy && input.radiotherapy) throw new Error('Radiotherapy details need radiotherapy in the decision.');
  return { decision: plain(input.decision, 'Decision', 2000), treatments, radiotherapy: radiotherapy ? draftRadiotherapy(input.radiotherapy, now) : null };
}
// Treatment days: one cycle every interval days from the start, weekends moved to Monday.
export function cycleDates(start, interval, cycles) {
  return Array.from({ length: cycles }, (_, index) => {
    let day = addDays(start, index * interval);
    while ([0, 6].includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = addDays(day, 1);
    return day;
  });
}
// A scheme drug: "<name> <dose> <basis> d<days> <route>[ round <mg>]"; basis mg/m², mg/kg, mg (fixed) or AUC (carboplatin, Calvert).
const regimenLine = /^(.+?) (\d+(?:\.\d+)?) (mg\/m²|mg\/kg|mg|AUC) d(\d{1,2}(?:[,-]\d{1,2})*) (.+?)(?: round (\d+(?:\.\d+)?))?$/;
export function parseRegimen(text) {
  return String(text || '').split(';').map(item => item.trim()).filter(Boolean).map(line => {
    const match = line.match(regimenLine);
    if (!match) throw new Error('Write each scheme drug as “name dose basis d<days> route”, for example “Oxaliplatin 85 mg/m² d1 IV infusion”.');
    const [, label, dose, basis, days, route, round] = match;
    return { id: label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), label, base: Number(dose), basis, days, route, round: round ? Number(round) : 0.1 };
  });
}
// A supportive medicine: "Ondansetron 8 mg Oral Every 8 hours as needed" (name, dose, route, frequency); other text is kept as written.
export const parseSupportive = text => String(text || '').split(';').map(item => item.trim()).filter(Boolean).map(line => {
  const match = line.match(/^(\S+) (\d+(?:\.\d+)? ?(?:mg|g|mL)) (Oral|IV|Subcutaneous) (.+)$/);
  return match ? { name: match[1], dose: match[2], route: match[3], frequency: match[4] } : { text: line };
});
export function draftCourse(input, protocols, now = getDemoNow()) {
  const protocol = protocols.find(item => item.id === input?.protocolId);
  if (!protocol) throw new Error('Choose a treatment protocol.');
  if (!isDate(input.start) || input.start < tallinnDate(now)) throw new Error('Choose a start date from today.');
  const cycles = input.cycles ?? protocol.cycles;
  if (!Number.isInteger(cycles) || cycles < 1 || cycles > 24) throw new Error('Enter 1 to 24 cycles.');
  // SIM12 0O19: a course begun elsewhere or before go-live continues at its next cycle (e.g. 7 of 12).
  const first = input.firstCycle ?? 1;
  if (!Number.isInteger(first) || first < 1 || first > cycles) throw new Error('Enter a first cycle number from 1 to the number of cycles.');
  return { protocolId: protocol.id, label: protocol.label, drugs: protocol.drugs, regimen: protocol.regimen || '', supportive: protocol.supportive || '', interval: protocol.interval, start: input.start, cycles: cycleDates(input.start, protocol.interval, cycles - first + 1).map((date, index) => ({ number: first + index, date, status: 'Planned' })) };
}
// A pathway step that needs a tumour board decision stays blocked until one is signed for the patient.
export const stepBlocked = (step, decisions) => step.requiresDecision && !decisions.some(item => item.decision?.signedAt);
// Patient calendar: board meetings, treatment cycles and radiotherapy fractions from today.
// Booked radiotherapy sessions are outpatient appointments of the machine; boards without bookings (older plans) are derived from the start date.
export const rtSessions = (appointments, patientId) => appointments.filter(item => item.patientId === patientId && /^Radiotherapy fraction/.test(item.reason || '') && !['Cancelled', 'No-show'].includes(item.status)).toSorted((a, b) => a.start.localeCompare(b.start));
export function treatmentCalendar(rows, patientId, from = tallinnDate(getDemoNow()), appointments = []) {
  const own = rows.filter(item => item.patientId === patientId), entries = [];
  for (const board of own.filter(item => item.type === 'board' && !item.decision?.signedAt)) entries.push({ date: tallinnDate(board.meeting), time: '14:00', label: boards.find(item => item.id === board.boardId)?.label, kind: 'Tumour board' });
  for (const course of own.filter(item => item.type === 'course' && item.status !== 'Stopped' && !item.hold)) for (const cycle of course.cycles.filter(item => item.status === 'Planned' || item.status === 'Delayed')) entries.push({ date: cycle.date, time: '09:00', label: `${course.label} · ${cycle.number}/${course.cycles.at(-1).number}`, kind: 'Chemotherapy' });
  for (const board of own.filter(item => item.type === 'board' && item.decision?.radiotherapy)) {
    const plan = board.decision.radiotherapy, delivered = board.delivered || 0, booked = rtSessions(appointments, patientId);
    booked.slice(delivered).forEach((item, index) => entries.push({ date: tallinnDate(item.start), time: new Date(item.start).toLocaleTimeString('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit' }), label: `${plan.site} · ${delivered + index + 1}/${plan.fractions} · ${plan.linac}`, kind: 'Radiotherapy', appointmentId: item.id }));
    let day = plan.start, count = booked.length ? plan.fractions : 0;
    while (count < plan.fractions) {
      if (![0, 6].includes(new Date(day + 'T12:00:00Z').getUTCDay())) { count++; if (count > delivered) entries.push({ date: day, time: '08:00', label: `${plan.site} · ${count}/${plan.fractions} · ${plan.linac}`, kind: 'Radiotherapy' }); }
      day = addDays(day, 1);
    }
  }
  return entries.filter(item => item.date >= from).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

// ---- Laboratory: analysers, reference ranges and quality markers ----
export const analysers = [
  { id: 'cobas', label: 'Cobas c503 · Central laboratory', method: 'Photometry and indirect ISE' },
  { id: 'sysmex', label: 'Sysmex XN · Haematology laboratory', method: 'Flow cytometry and SLS haemoglobin' },
  { id: 'abl', label: 'ABL90 · Point of care', method: 'Direct ISE in whole blood' },
];
export const sexes = ['Any', 'Female', 'Male'];
// Most specific matching range for the analyser, sex and age, otherwise the test catalogue's interval.
export function referenceFor(testId, analyserId, patient, ranges, on = getDemoNow(), specialties) {
  const analyser = analysers.find(item => item.id === analyserId), age = patient?.dob ? ageOn(patient.dob, tallinnDate(on)) : null;
  const special = perinatalReference(testId, patient, specialties, on);
  if (special) return { ...special, analyser: analyser?.label || '', method: analyser?.method || '' };
  const matches = ranges.filter(item => item.testId === testId && item.analyserId === analyserId && (item.sex === 'Any' || item.sex === patient?.sex) && (age === null || (age >= item.minAge && age <= item.maxAge)));
  const best = matches.sort((a, b) => Number(b.sex !== 'Any') - Number(a.sex !== 'Any') || (a.maxAge - a.minAge) - (b.maxAge - b.minAge))[0];
  return best
    ? { low: best.low, high: best.high, analyser: analyser?.label || '', method: analyser?.method || '', basis: `${best.sex} · ${best.minAge}–${best.maxAge}` }
    : { low: tests[testId].reference[0], high: tests[testId].reference[1], analyser: analyser?.label || '', method: analyser?.method || '', basis: tests[testId].group === 'drug' ? 'Therapeutic target' : 'Catalogue default' };
}
export const qualityMarkers = ['Haemolysis index', 'Lipaemia index', 'Icterus index'];
// Mock analyser indices for a work item: a stable value per item and marker.
export function analyserIndices(itemId) {
  const hash = [...itemId].reduce((sum, character) => (sum * 31 + character.charCodeAt(0)) % 100003, 7);
  return { 'Haemolysis index': hash % 150, 'Lipaemia index': (hash >> 3) % 120, 'Icterus index': (hash >> 5) % 40 };
}
// Rules that propose cancelling the order: marker above the limit for one of the item's tests.
export function qualityFindings(indices, testIds, rules) {
  return rules.filter(rule => indices[rule.marker] > rule.limit && rule.tests.split(',').map(item => item.trim()).some(id => testIds.includes(id))).map(rule => ({ marker: rule.marker, value: indices[rule.marker], limit: rule.limit, action: rule.action }));
}

// ---- Pathology ----
export const pathologySteps = ['Accessioned', 'Grossed', 'Stained', 'Reported', 'Archived'];
export const hasPathologyInterpretation = result => Boolean(
  result?.report?.microscopy?.trim() || result?.report?.conclusion?.trim() || result?.snomedCodes?.length
);
export function draftBlocks(blocks, stains) {
  if (!Array.isArray(blocks) || !blocks.length || blocks.length > 20) throw new Error('Enter one to twenty blocks.');
  const seen = new Set();
  return blocks.map(block => {
    const id = plain(block?.id, 'Block', 6);
    if (!/^[A-Z]\d{1,2}$/.test(id) || seen.has(id)) throw new Error('Name each block once, for example A1.');
    seen.add(id);
    if (!Number.isInteger(block.pieces) || block.pieces < 1 || block.pieces > 20) throw new Error('Enter 1 to 20 tissue pieces per block.');
    const list = block.stains || [];
    if (!Array.isArray(list) || list.some(item => !stains.some(stain => stain.code === item?.code) || !Number.isInteger(item.count) || item.count < 1 || item.count > 20)) throw new Error('Choose stains from the catalogue with 1 to 20 slides each.');
    return { id, pieces: block.pieces, stains: list.map(item => ({ code: item.code, count: item.count })) };
  });
}
export const slideCount = work => (work?.blocks || []).reduce((sum, block) => sum + block.stains.reduce((total, item) => total + item.count, 0), 0);

// ---- Lab worksheet analytics ----
export const workType = item => item.label && /Histology|Cytology/.test(item.label) ? 'Pathology' : /culture/i.test(item.label || '') ? 'Microbiology' : 'Clinical chemistry and haematology';
export function worksheetAnalytics(items, results, days = 7, today = tallinnDate(getDemoNow())) {
  const from = addDays(today, 1 - days), inRange = time => time && tallinnDate(time) >= from && tallinnDate(time) <= today;
  const byType = {}, byPerson = {}, byDay = Object.fromEntries(Array.from({ length: days }, (_, index) => [addDays(from, index), 0]));
  for (const item of items) {
    const row = byType[workType(item)] ||= { items: 0, open: 0, released: 0, cancelled: 0, tests: 0 };
    row.items++; row.tests += item.tests.length;
    if (item.status === 'Released') row.released++; else if (item.status === 'Cancelled') row.cancelled++; else row.open++;
    if (item.statusBy && inRange(item.statusAt)) (byPerson[item.statusBy] ||= { steps: 0, released: 0 }).steps++;
  }
  for (const result of results.filter(row => row.releasedAt && inRange(row.releasedAt))) {
    (byPerson[result.releasedBy] ||= { steps: 0, released: 0 }).released++;
    byDay[tallinnDate(result.releasedAt)]++;
  }
  return { from, byType, byPerson, byDay };
}

// ---- Editable catalogues ----
const text = (id, label, max = 120) => ({ id, label, kind: 'text', max });
const number = (id, label, min, max) => ({ id, label, kind: 'number', min, max });
const choice = (id, label, options) => ({ id, label, kind: 'choice', options });
const flag = (id, label) => ({ id, label, kind: 'flag' });
export const catalogues = {
  stains: { label: 'Stains', owner: 'laboratory', key: 'code', fields: [text('code', 'Code', 12), text('label', 'Name', 80), text('service', 'Service code', 12)] },
  referenceRanges: { label: 'Reference ranges', owner: 'laboratory', fields: [choice('testId', 'Test', () => Object.keys(tests).filter(id => !tests[id].report)), choice('analyserId', 'Analyser', () => analysers.map(item => item.id)), choice('sex', 'Sex', () => sexes), number('minAge', 'From age', 0, 120), number('maxAge', 'To age', 0, 120), number('low', 'Lower limit', -100, 100000), number('high', 'Upper limit', -100, 100000)] },
  qualityRules: { label: 'Quality rules', owner: 'laboratory', fields: [choice('marker', 'Quality marker', () => qualityMarkers), number('limit', 'Limit', 0, 1000), text('tests', 'Tests (codes, comma separated)', 200), text('action', 'Proposed action', 120)] },
  protocols: { label: 'Treatment protocols', owner: 'admin', key: 'id', fields: [text('id', 'Code', 20), text('label', 'Name', 80), text('drugs', 'Drugs', 200), number('interval', 'Days between cycles', 1, 90), number('cycles', 'Cycles', 1, 24), text('regimen', 'Drugs per day (name dose basis d<days> route [round mg]; …)', 1000), { ...text('supportive', 'Supportive medicines (name dose route frequency; …)', 300), optional: true }] },
  pathway: { label: 'Oncology pathway steps', owner: 'admin', key: 'id', fields: [text('id', 'Code', 20), text('label', 'Step', 100), flag('requiresDecision', 'Needs a tumour board decision')] },
  hygiene: { label: 'Hygiene book', owner: 'admin', fields: [text('title', 'Section', 100), text('text', 'Instructions', 2000)] },
  guidelines: { label: 'Treatment guidelines', owner: 'admin', fields: [text('label', 'Name', 100), text('url', 'Address (https)', 300), { ...text('codes', 'ICD-10 codes (prefixes, comma separated)', 100), optional: true }] },
};
export const seedConfig = {
  stains: [
    { code: 'HE', label: 'Haematoxylin and eosin', service: '66101' }, { code: 'PAS', label: 'Periodic acid–Schiff', service: '66102' }, { code: 'GIE', label: 'Giemsa', service: '66102' },
    { code: 'CK7', label: 'Immunohistochemistry CK7', service: '66110' }, { code: 'CK20', label: 'Immunohistochemistry CK20', service: '66110' }, { code: 'TTF1', label: 'Immunohistochemistry TTF-1', service: '66110' }, { code: 'KI67', label: 'Immunohistochemistry Ki-67', service: '66110' },
  ],
  referenceRanges: [
    { testId: 'hb', analyserId: 'sysmex', sex: 'Female', minAge: 18, maxAge: 120, low: 117, high: 153 }, { testId: 'hb', analyserId: 'sysmex', sex: 'Male', minAge: 18, maxAge: 120, low: 134, high: 170 },
    { testId: 'creatinine', analyserId: 'cobas', sex: 'Female', minAge: 18, maxAge: 120, low: 49, high: 90 }, { testId: 'creatinine', analyserId: 'cobas', sex: 'Male', minAge: 18, maxAge: 120, low: 64, high: 104 },
    { testId: 'alt', analyserId: 'cobas', sex: 'Female', minAge: 18, maxAge: 120, low: 0, high: 35 }, { testId: 'alt', analyserId: 'cobas', sex: 'Male', minAge: 18, maxAge: 120, low: 0, high: 45 },
    { testId: 'potassium', analyserId: 'abl', sex: 'Any', minAge: 0, maxAge: 120, low: 3.4, high: 4.5 }, { testId: 'sodium', analyserId: 'abl', sex: 'Any', minAge: 0, maxAge: 120, low: 136, high: 146 },
    { testId: 'egfr', analyserId: 'cobas', sex: 'Any', minAge: 70, maxAge: 120, low: 45, high: 120 },
  ],
  qualityRules: [
    { marker: 'Haemolysis index', limit: 90, tests: 'potassium, ldh, ast', action: 'Cancel and collect a new sample' },
    { marker: 'Lipaemia index', limit: 100, tests: 'sodium, chloride', action: 'Cancel and collect a fasting sample' },
  ],
  protocols: [
    { id: 'CARBO-PEM', label: 'Carboplatin and pemetrexed', drugs: 'Carboplatin AUC 5 · Pemetrexed 500 mg/m²', interval: 21, cycles: 4, regimen: 'Pemetrexed 500 mg/m² d1 IV infusion round 25; Carboplatin 5 AUC d1 IV infusion round 10', supportive: 'Ondansetron 8 mg Oral Every 8 hours as needed' },
    // eviQ ID637 FOLFOX6 modified: fixed folinate 50 mg; the 46-hour fluorouracil infusion runs over days 1–2.
    { id: 'FOLFOX', label: 'FOLFOX', drugs: 'Oxaliplatin 85 mg/m² · Folinic acid · Fluorouracil', interval: 14, cycles: 12, regimen: 'Oxaliplatin 85 mg/m² d1 IV infusion round 5; Calcium folinate 50 mg d1 IV bolus; Fluorouracil bolus 400 mg/m² d1 IV bolus round 10; Fluorouracil 46-hour infusion 2400 mg/m² d1-2 IV infusion round 10', supportive: 'Ondansetron 8 mg Oral Every 8 hours as needed' },
    { id: 'R-CHOP', label: 'R-CHOP', drugs: 'Rituximab · Cyclophosphamide · Doxorubicin · Vincristine · Prednisolone', interval: 21, cycles: 6, regimen: 'Rituximab 375 mg/m² d1 IV infusion round 10; Cyclophosphamide 750 mg/m² d1 IV infusion; Doxorubicin 50 mg/m² d1 IV bolus; Vincristine 1.4 mg/m² d1 IV bolus; Prednisolone 100 mg d1-5 Oral', supportive: 'Ondansetron 8 mg Oral Every 8 hours as needed' },
    { id: 'AC', label: 'Doxorubicin and cyclophosphamide', drugs: 'Doxorubicin 60 mg/m² · Cyclophosphamide 600 mg/m²', interval: 21, cycles: 4, regimen: 'Doxorubicin 60 mg/m² d1 IV bolus; Cyclophosphamide 600 mg/m² d1 IV infusion', supportive: 'Ondansetron 8 mg Oral Every 8 hours as needed' },
  ],
  pathway: [
    { id: 'staging', label: 'Staging (TNM) recorded', requiresDecision: false }, { id: 'investigations', label: 'Staging investigations completed', requiresDecision: false },
    { id: 'board', label: 'Tumour board decision recorded', requiresDecision: true }, { id: 'line', label: 'Line of treatment chosen', requiresDecision: true },
    { id: 'booking', label: 'Procedures and treatment booked', requiresDecision: true }, { id: 'orders', label: 'Medication orders prepared', requiresDecision: true },
  ],
  hygiene: [
    { title: 'Hand hygiene', text: 'Use alcohol hand rub before and after patient contact, before clean procedures and after contact with body fluids or the patient’s surroundings. Wash hands with soap and water after caring for a patient with C. difficile or norovirus.' },
    { title: 'Contact precautions', text: 'Single room or cohort with the same agent. Gloves and a disposable apron for every contact. Dedicated equipment stays in the room. Mark the door and the chart.' },
    { title: 'Droplet and airborne precautions', text: 'Droplet: surgical mask within two metres. Airborne: negative-pressure room if available and an FFP2 or FFP3 respirator. Keep the door closed.' },
    { title: 'Cleaning and disinfection', text: 'Clean isolation rooms daily and at discharge with a chlorine-based product for C. difficile and norovirus. Record the final cleaning before the bed is released.' },
  ],
  guidelines: [
    { label: 'Hospital antimicrobial treatment guideline (demo link)', url: 'https://example.org/antimicrobial-guideline' },
    { label: 'Surgical antibiotic prophylaxis (demo link)', url: 'https://example.org/surgical-prophylaxis' },
    { label: 'COPD exacerbation guideline (demo link)', url: 'https://example.org/copd-exacerbation', codes: 'J44' },
    { label: 'Atrial fibrillation guideline (demo link)', url: 'https://example.org/atrial-fibrillation', codes: 'I48' },
    { label: 'Community-acquired pneumonia guideline (demo link)', url: 'https://example.org/pneumonia', codes: 'J18, J15' },
  ],
};
// Guidelines tied to a diagnosis: a listed ICD-10 prefix matches the code (J44 matches J44.1).
export const guidelinesFor = (guidelines, code) => (guidelines || []).filter(item => item.codes && item.codes.split(',').some(prefix => prefix.trim() && code.startsWith(prefix.trim())));
// SIM16: only the laboratory lead (manageLabCatalogues) or an administrator changes laboratory catalogues and sees work per person.
export const canManageLabCatalogues = user => isAdmin(user) || allows(user, 'manageLabCatalogues');
export const canEditCatalogue = (key, user, role) => catalogues[key]?.owner === 'laboratory' ? role === 'laboratory' && isLaboratory(user) && canManageLabCatalogues(user) : isAdmin(user);
// Validates a catalogue's entries against its fields; keyed catalogues list each key once.
export function checkCatalogue(key, items) {
  const schema = catalogues[key];
  if (!schema) throw new Error('The catalogue was not found.');
  if (!Array.isArray(items) || items.length > 100) throw new Error('A catalogue holds up to 100 entries.');
  const rows = items.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(id => !schema.fields.some(field => field.id === id))) throw new Error(`Entry ${index + 1} has unsupported fields.`);
    return Object.fromEntries(schema.fields.map(field => {
      const value = item[field.id], where = `“${field.label}” in entry ${index + 1}`;
      if (field.kind === 'flag') { if (typeof value !== 'boolean') throw new Error(`Check ${where}.`); return [field.id, value]; }
      if (field.kind === 'number') { if (typeof value !== 'number' || !Number.isFinite(value) || value < field.min || value > field.max) throw new Error(`Enter a number from ${field.min} to ${field.max} in ${where}.`); return [field.id, value]; }
      if (field.kind === 'choice') { if (!field.options().includes(value)) throw new Error(`Choose ${where} from the list.`); return [field.id, value]; }
      if (field.optional && (value === undefined || value === '')) return [field.id, ''];
      if (typeof value !== 'string' || !value.trim() || value.length > field.max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw new Error(`Fill in ${where} (up to ${field.max} characters).`);
      return [field.id, value.trim()];
    }));
  });
  if (schema.key && new Set(rows.map(row => row[schema.key])).size !== rows.length) throw new Error('Each code can be listed once.');
  if (key === 'referenceRanges' && rows.some(row => row.low >= row.high || row.minAge > row.maxAge)) throw new Error('Low must be below high and the age range must run forward.');
  if (key === 'guidelines' && rows.some(row => !/^https:\/\/[^\s<>"]+$/.test(row.url))) throw new Error('Guideline addresses start with https://.');
  if (key === 'guidelines' && rows.some(row => row.codes && row.codes.split(',').some(code => !/^[A-Z]\d{2}(\.\d{1,2})?$/.test(code.trim())))) throw new Error('List ICD-10 codes or prefixes such as J44 or I48.9, separated by commas.');
  if (key === 'qualityRules' && rows.some(row => row.tests.split(',').some(id => !tests[id.trim()]))) throw new Error('Name tests by their catalogue codes, for example potassium.');
  if (key === 'protocols') rows.forEach(row => parseRegimen(row.regimen));
  return rows;
}
