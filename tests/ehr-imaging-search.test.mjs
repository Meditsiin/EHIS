import { sample } from '../ehr/catalogue-data.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { findImagingStudies } from '../ehr/radiology.js';
import { setLanguage } from '../ehr/i18n.js';
import { defaultOrderConfig, imagingHospitalsFor, imagingAvailableAt } from '../ehr/orders.js';

test('hospital browsing stays local while study and modality searches find capable alternatives', () => {
  const config = structuredClone(defaultOrderConfig);
  const mri = config.imaging.find(study => study.id === 'imaging-mr');
  assert.equal(imagingAvailableAt(config, mri, 'lakeside'), false);
  assert.ok(!findImagingStudies(config, '', 'all', 'lakeside').some(study => study.id === mri.id));
  const mr = findImagingStudies(config, '', 'mr', 'lakeside');
  assert.equal(mr[0].id, mri.id);
  if (sample) assert.equal(mr.length, 2);
  else assert.ok(mr.length > 200);
  assert.ok(mr.every(study => study.modality === 'MRI' && !imagingAvailableAt(config, study, 'lakeside')));
  assert.deepEqual(findImagingStudies(config, 'MRI', 'all', 'lakeside'), mr);
  assert.deepEqual(imagingHospitalsFor(config, mri).map(hospital => hospital.id), ['central']);
  const mixed = { ...config, imaging: [mri, config.imaging.find(study => study.id === 'imaging-ct')] };
  assert.deepEqual(findImagingStudies(mixed, 'imaging', 'all', 'lakeside').map(study => study.id), ['imaging-ct', mri.id], 'Available matches precede unavailable matches');
  setLanguage('et');
  try { assert.deepEqual(findImagingStudies(config, 'MRT', 'all', 'lakeside'), mr); }
  finally { setLanguage('en'); }
});

test('large imaging catalogues can be narrowed by full name, modality and translated names', () => {
  const config = { imaging: Array.from({ length: 150 }, (_, index) => ({ id: `study-${index}`, label: `Follow-up examination ${index}`, modality: index % 2 ? 'MRI' : 'CT' })) };
  assert.equal(findImagingStudies(config).length, 150);
  assert.equal(findImagingStudies(config, '', 'mr').length, 75);
  assert.deepEqual(findImagingStudies(config, 'examination 149 MRI').map(item => item.id), ['study-149']);
  assert.deepEqual(findImagingStudies(config, 'study-148', 'ct').map(item => item.id), ['study-148']);
  assert.deepEqual(findImagingStudies(config, 'unconfigured study'), []);
  setLanguage('et');
  try {
    assert.equal(findImagingStudies(config, 'MRT').length, 75);
    assert.equal(findImagingStudies(config, 'KT').length, 75);
  } finally { setLanguage('en'); }
});
