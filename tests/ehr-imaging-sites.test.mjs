import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { checkCatalogue } from '../ehr/or-icu.js';
import { defaultOrderConfig, orderCatalogues, imagingAvailableAt, imagingHospitalsFor, studiesOf, freeTimes, bookOf } from '../ehr/orders.js';
import { demoNow, tallinnDate } from '../ehr/model.js';

const mriAnswers = { 'Pacemaker or ICD': false, 'Other implants': false, 'Metal fragments': false, Claustrophobia: false };
const mri = { patientId: 'DEMO-2048', encounterId: 'current', studyId: 'imaging-mr', modality: 'mr', region: 'head', contrast: false, priority: 'Routine', question: 'Synthetic hospital availability check.', scheduledAt: null, fields: mriAnswers };
const ct = { ...mri, studyId: 'imaging-ct', modality: 'ct', fields: {} };

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehr-imaging-sites-'));
  const databasePath = path.join(directory, 'ehr');
  let api, server, origin;
  async function start() {
    api = createEhrApi({ databasePath });
    server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = `http://127.0.0.1:${server.address().port}/api/ehr`;
  }
  async function stop() { await new Promise(resolve => server.close(resolve)); api.close(); }
  await start();
  async function as(userId) {
    let cookie;
    const request = async (route, method = 'GET', body, role = 'clinician') => {
      const response = await fetch(origin + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': role, ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    assert.equal((await request('/session', 'POST', { userId, password: demoPassword })).status, 200);
    return request;
  }
  return { as, async restart() { await stop(); await start(); }, async close() { await stop(); await rm(directory, { recursive: true, force: true }); } };
}

test('configured hospital offerings apply to studies and old configurations inherit synthetic defaults', () => {
  const config = structuredClone(defaultOrderConfig), studies = studiesOf(config);
  const study = studies.find(row => row.id === 'imaging-mr'), ctStudy = studies.find(row => row.id === 'imaging-ct');
  assert.equal(imagingAvailableAt(config, study, 'lakeside'), false);
  assert.equal(imagingAvailableAt(config, study, 'central'), true);
  assert.deepEqual(imagingHospitalsFor(config, study).map(row => row.id), ['central']);
  assert.equal(imagingAvailableAt(config, ctStudy, 'lakeside'), true);
  assert.equal(imagingAvailableAt(config, ctStudy, 'north-coast'), true);
  assert.equal(imagingAvailableAt(config, ctStudy, 'harbour-rehab'), false);
  assert.equal(imagingAvailableAt(config, ctStudy, 'unknown'), false);
  assert.equal(imagingAvailableAt(config, { ...study, kind: 'service' }, 'central'), false);
  const oldConfig = { ...config };
  delete oldConfig.imagingSites;
  assert.equal(imagingAvailableAt(oldConfig, study, 'central'), true);
  assert.equal(imagingAvailableAt(oldConfig, study, 'lakeside'), false);
  config.imagingSites = config.imagingSites.filter(row => row.label !== 'Uku General Hospital');
  assert.equal(imagingAvailableAt(config, ctStudy, 'lakeside'), false, 'An explicitly absent hospital has no inferred offerings');
});

test('hospital offering configuration validates known hospitals, modalities and duplicates', () => {
  const schemas = orderCatalogues(defaultOrderConfig), row = defaultOrderConfig.imagingSites[0];
  assert.equal(checkCatalogue('imagingSites', defaultOrderConfig.imagingSites, schemas).length, 4);
  assert.throws(() => checkCatalogue('imagingSites', [{ ...row, label: 'Unknown hospital' }], schemas), /Hospital/);
  assert.throws(() => checkCatalogue('imagingSites', [{ ...row, modalities: 'CT; Unknown scanner' }], schemas), /Available modalities/);
  assert.throws(() => checkCatalogue('imagingSites', [row, row], schemas), /listed once/);
  assert.throws(() => checkCatalogue('imagingSites', [{ ...row, modalities: 'MRI; MRI' }], schemas), /listed once per hospital/);
  assert.throws(() => checkCatalogue('imagingSites', [{ ...row, modalities: ';' }], schemas), /at least one/);
});

test('orders enforce actual hospital offerings, normalize explicit local destinations, and retain referral limits', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres');
    assert.equal((await doctor('/imaging-orders', 'POST', { ...mri, destinationId: 'lakeside' })).status, 400, 'The demo Kärdla site does not offer MRI');
    assert.equal((await doctor('/imaging-orders', 'POST', { ...ct, destinationId: 'harbour-rehab' })).status, 400);
    assert.equal((await doctor('/imaging-orders', 'POST', { ...ct, destinationId: 'unknown' })).status, 400);
    assert.equal((await doctor('/imaging-orders', 'POST', { ...ct, hospitalId: 'lakeside' })).status, 400, 'Clients cannot forge the server-computed target metadata');
    const unbookable = '2026-12-05T18:17:00+02:00';
    assert.equal((await doctor('/imaging-orders', 'POST', { ...ct, destinationId: 'central', scheduledAt: unbookable })).status, 400, 'Calling the home hospital external cannot bypass its calendar');
    let response = await doctor('/imaging-orders', 'POST', { ...ct, destinationId: 'central' });
    assert.equal(response.status, 200);
    assert.equal(response.data.imagingOrders.at(-1).hospitalId, 'central');
    assert.equal(response.data.imagingOrders.at(-1).destinationId, undefined);
    response = await doctor('/imaging-orders', 'POST', { ...ct, destinationId: 'lakeside', scheduledAt: unbookable });
    assert.equal(response.status, 200);
    assert.deepEqual(['hospitalId', 'destinationId', 'machineId'].map(key => response.data.imagingOrders.at(-1)[key]), ['lakeside', 'lakeside', undefined], 'A supported remote request remains an external referral without local resources');
    assert.equal((await doctor('/imaging-orders', 'POST', { ...ct, destinationId: 'lakeside', machineId: 'machine-ct' })).status, 400);
    assert.equal((await doctor('/profile', 'PUT', { hospitalId: 'lakeside', avatar: null })).status, 200);
    assert.equal((await doctor('/imaging-orders', 'POST', mri)).status, 400, 'An omitted destination still checks the current profile hospital');
    assert.equal((await doctor('/imaging-orders', 'POST', { ...mri, destinationId: 'lakeside' })).status, 400, 'An explicit home destination receives the same availability checks');
    response = await doctor('/imaging-orders', 'POST', { ...mri, destinationId: 'central' });
    assert.equal(response.status, 200);
    const referral = response.data.imagingOrders.at(-1);
    assert.deepEqual([referral.hospitalId, referral.destinationId, referral.machineId, referral.scheduledAt], ['central', 'central', undefined, null], 'The capable alternative is an unscheduled external referral from Kärdla');
  } finally { await app.close(); }
});

test('administrator availability edits persist and apply to new orders while existing bookings survive', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), radiologist = await app.as('demo-indrek');
    const initial = (await doctor('/workspace')).data;
    const study = studiesOf(initial.orderConfig).find(row => row.id === 'imaging-mr');
    const time = freeTimes(study, tallinnDate(demoNow), bookOf(initial), null, 'machine-mr-15')[0];
    let response = await doctor('/imaging-orders', 'POST', { ...mri, scheduledAt: time, machineId: 'machine-mr-15' });
    assert.equal(response.status, 200);
    const booked = response.data.imagingOrders.at(-1);
    const config = response.data.orderConfig;
    const items = config.imagingSites.filter(row => row.label !== 'Uku General Hospital').map(row => row.label === 'Taara Regional Hospital' ? { ...row, modalities: 'Radiograph; Ultrasound; CT' } : row);
    assert.equal((await radiologist('/order-config/imagingSites', 'POST', { expectedVersion: config.versions.imagingSites, items }, 'radiology')).status, 403, 'Hospital-wide capabilities require administrator access');
    response = await doctor('/order-config/imagingSites', 'POST', { expectedVersion: config.versions.imagingSites, items });
    assert.equal(response.status, 200);
    assert.equal(response.data.imagingOrders.find(row => row.id === booked.id).scheduledAt, time);
    assert.equal((await doctor('/imaging-orders', 'POST', mri)).status, 400);
    assert.equal((await doctor('/imaging-orders', 'POST', { ...ct, destinationId: 'lakeside' })).status, 400, 'Missing configured site rows remain unavailable through the API');
    assert.equal((await radiologist(`/imaging-orders/${booked.id}/add-study`, 'POST', { studyId: 'imaging-mr', region: 'head' }, 'radiology')).status, 400, 'Adding an examination is a new availability-checked request');
    response = await radiologist(`/imaging-orders/${booked.id}/schedule`, 'POST', { expectedVersion: booked.version, scheduledAt: time, machineId: 'machine-mr-3' }, 'radiology');
    assert.equal(response.status, 200, 'Existing appointments can be rearranged without losing their accepted study');
    assert.equal(response.data.imagingOrders.find(row => row.id === booked.id).machineId, 'machine-mr-3');
    const version = response.data.orderConfig.versions.imagingSites;
    assert.equal((await doctor('/order-config/imagingSites', 'POST', { expectedVersion: version, items: [{ label: 'Unknown hospital', modalities: 'MRI' }] })).status, 400);
    await app.restart();
    const restarted = (await (await app.as('demo-andres'))('/workspace')).data;
    assert.deepEqual(restarted.orderConfig.imagingSites, response.data.orderConfig.imagingSites);
    assert.equal(restarted.orderConfig.versions.imagingSites, version);
    assert.equal(restarted.imagingOrders.find(row => row.id === booked.id).hospitalId, 'central');
  } finally { await app.close(); }
});
