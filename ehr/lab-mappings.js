import { immunologyCodes } from './immunology.js';

// Ordering aliases only. They do not assign a method-specific LOINC to historical results.
export const orderCodes = {
  alt: '1743-4', ast: '30239-8', albumin: '61151-7', ldh: '14804-9', urate: '3084-1', upcr: '2890-2',
  fibrinogen: '48664-7', inr: 'ELHR-178', groupscreen: 'ELHR-3548', cordgroup: 'ELHR-170', vancomycin: '20578-1', pocglucose: '14743-9',
};
export const labLoinc = {
  ...immunologyCodes,
  ret: '60474-4', retpct: '17849-1',
  hb: '718-7', wbc: '6690-2', plt: '777-3', rbc: '789-8', hct: '4544-3', mcv: '787-2',
  mch: '785-6', mchc: '786-4', rdw: '788-0', neut: '751-8', lymph: '731-0', mono: '742-7',
  eos: '711-2', baso: '704-7', sodium: '2951-2', potassium: '2823-3', chloride: '2075-0',
  creatinine: '14682-9', urea: '22664-7', calcium: '2000-8', magnesium: '2601-3',
  phosphate: '14879-1', glucose: '14749-6', alp: '6768-6', ggt: '2324-2', bilirubin: '14631-6',
  protein: '2885-2', lipase: '3040-3', crp: '1988-5', pct: '33959-8', aptt: '14979-9',
  gashb: '30350-3', ph: '2744-1', pco2: '2019-8', po2: '2703-7', troponin: '67151-1', ck: '2157-6',
  ntprobnp: '33762-6', tsh: '3016-3', hba1c: '59261-8', cea: '2039-6', ca199: '24108-3',
  tacrolimus: '11253-2', ciclosporin: '3520-4', pth: '14866-8', ferritin: '2276-4', tsat: '13452-8',
  flupcr: '34487-9', flubpcr: '40982-1',
  paracetamol: '3298-7', ethanol: '5643-2', salicylate: '4024-6', hcg: '19080-1',
};

// These LOINCs identify the specimen as well as the analyte. The ordering
// aliases above alone cannot identify the sample used for a measurement.
const gasCodes = {
  'Arterial blood': { ph: labLoinc.ph, pco2: labLoinc.pco2, po2: labLoinc.po2 },
  'Venous blood': { ph: '2746-6', pco2: '2021-4', po2: '2705-2', gashb: labLoinc.gashb },
  'Capillary blood': { ph: '2745-8', pco2: '2020-6', po2: '2704-5' },
};
export const resultLoinc = (id, material) => ['ph', 'pco2', 'po2', 'gashb'].includes(id)
  ? gasCodes[material]?.[id] : labLoinc[id];
