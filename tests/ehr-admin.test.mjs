import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createEhrApi } from '../server/ehr-api.mjs';
import { staff } from '../ehr/care-teams.js';
import { seedAdminConfig, fieldsOf, checkItems, withCodeHistory, codeOn, serviceFor, parseTable, importRows, mergeImport, checkFormSave, fieldStatistics, searchSnomed, activeOn, overlapping } from '../ehr/admin.js';
import { demoPassword } from '../server/ehr-security.mjs';
import { testFinding } from '../scripts/test-site.mjs';
import { migrateCatalogue, snomedSeed } from '../server/ehr-admin.mjs';

const maya = 'DEMO-2048', leo = 'DEMO-2051';

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehis-ehr-admin-'));
  const databasePath = path.join(directory, 'ehr');
  let api = createEhrApi({ databasePath });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function as(userId) {
    let cookie;
    const call = async (route, method = 'GET', body, role = 'clinician', headers = {}) => {
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': role, ...(cookie ? { Cookie: cookie } : {}), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    await call('/session', 'POST', { userId: 'demo-andres', password: demoPassword });
    if (userId !== 'demo-andres') assert.equal((await call('/session', 'POST', { userId, password: demoPassword })).status, 200);
    return call;
  }
  // Reopens the API on the same database, as a software update would.
  const restart = () => { api.close(); api = createEhrApi({ databasePath }); };
  return { as, restart, databasePath, async close() { await new Promise(resolve => server.close(resolve)); api.close(); await rm(directory, { recursive: true, force: true }); } };
}

test('older field catalogues gain EF without replacing custom fields or restoring deliberate later removals', () => {
  const custom = { ...seedAdminConfig.fields[0], label: 'Custom smoking field' }, ef = seedAdminConfig.fields.find(item => item.id === 'fld-ef');
  // version 10 adds the children's safeguarding check the same way.
  const safeguarding = seedAdminConfig.fields.find(item => item.id === 'fld-safeguarding');
  assert.deepEqual(migrateCatalogue('fields', [custom], 2), [custom, ef, safeguarding]);
  assert.deepEqual(migrateCatalogue('fields', [custom, { ...ef, label: 'Custom EF' }], 2).map(item => item.label), [custom.label, 'Custom EF', safeguarding.label]);
  assert.deepEqual(migrateCatalogue('fields', [custom], 3), [custom, safeguarding]);
  assert.deepEqual(migrateCatalogue('fields', [custom], 10), [custom]);
});

test('catalogue rules: validation, references, code history by date and CSV import', () => {
  const config = { ...seedAdminConfig };
  for (const key of Object.keys(seedAdminConfig)) assert.equal(checkItems(key, seedAdminConfig[key], { config, people: staff }).length, seedAdminConfig[key].length, key);
  assert.equal(config.resources.find(item => item.id === 'room-oncology-consultation').unit, 'clinic-oncology');
  assert.equal(config.orgUnits.find(item => item.id === 'clinic-oncology').parent, 'oncology');
  assert.equal(config.orgUnits.find(item => item.id === 'hospice').parent, 'palliative-care');
  assert.throws(() => checkItems('services', [{ ...seedAdminConfig.services[0], codes: 'bad code' }], { config }), /Codes/);
  assert.throws(() => checkItems('services', [{ ...seedAdminConfig.services[0], source: 'radiotherapy:unknown' }], { config }), /Generated from/);
  assert.throws(() => checkItems('resources', [{ ...seedAdminConfig.resources[0], unit: 'nowhere' }], { config }), /Unit/);
  assert.throws(() => checkItems('orgUnits', [{ id: 'a', label: 'A', type: 'Centre', parent: 'b', staff: '' }, { id: 'b', label: 'B', type: 'Centre', parent: 'a', staff: '' }], { config }), /own sub-unit/);
  assert.throws(() => checkItems('orgUnits', [{ label: 'A', type: 'Ward', parent: '', staff: 'nobody' }], { config, people: staff }), /Staff/);
  assert.throws(() => checkItems('fields', [{ ...seedAdminConfig.fields[0], options: 'Only one' }], { config }), /two options/);
  assert.throws(() => checkItems('templates', [{ ...seedAdminConfig.templates[0], validFrom: '2026-12-10', validTo: '2026-12-01' }], { config }), /end on or after/);

  // A changed code keeps the earlier one with its validity period; past dates still resolve to it.
  const before = seedAdminConfig.services.filter(item => item.id === 'visit-outpatient');
  const [changed] = withCodeHistory(before, [{ ...before[0], codes: '3012', price: 33 }], '2026-12-04');
  assert.equal(changed.validFrom, '2026-12-04');
  assert.deepEqual(changed.history, [{ codes: '3002', price: 31.5, validFrom: '', validTo: '2026-12-03' }]);
  assert.deepEqual(codeOn(changed, '2026-11-20'), { codes: ['3002'], price: 31.5 });
  assert.deepEqual(codeOn(changed, '2026-12-04'), { codes: ['3012'], price: 33 });
  assert.deepEqual(withCodeHistory(before, before, '2026-12-04'), before);
  assert.equal(serviceFor(seedAdminConfig.services, 'lab:sodium', '2026-12-04').service.id, 'lab-sodium');
  assert.equal(serviceFor(seedAdminConfig.services, 'lab:troponin', '2026-12-04').service.id, 'lab-other');
  assert.equal(serviceFor(seedAdminConfig.services, 'bedday:ward', '2025-12-31'), null, 'the bed-day code starts in 2026');
  assert.ok(!activeOn({ validTo: '2026-01-01' }, '2026-12-04'));

  // CSV (quoted, semicolons), tab-separated text and JSON; columns match ids or labels in either language.
  assert.deepEqual(parseTable('Name;Type\n"Gauze; 10 cm";Material\n').rows, [['Gauze; 10 cm', 'Material']]);
  assert.deepEqual(parseTable('label\tkind\r\nA\tRoom').header, ['label', 'kind']);
  assert.deepEqual(parseTable('[{"label":"A","stock":3}]').rows, [['A', '3']]);
  assert.throws(() => parseTable('label\n'), /header row and at least one entry/);
  const csv = 'Nimi,Type,Unit,In stock,Minimum stock,Colour\nIV cannula 20G,Material,4b,80,50,blue\nSyringe 10 mL,Material,4b,"1,5",10,\nBroken,Material,nowhere,1,1,';
  const resources = { fields: fieldsOf('resources'), items: config.resources, check: items => checkItems('resources', items, { config }) };
  const { entries, ignored } = importRows(resources, csv, { label: 'Nimi' });
  assert.deepEqual(ignored, ['Colour']);
  assert.deepEqual(entries.map(item => [item.row, item.update, Boolean(item.error)]), [[2, true, false], [3, false, true], [4, false, true]]);
  assert.match(entries[1].error, /In stock/);
  const merged = mergeImport(config.resources, entries);
  assert.equal(merged.length, config.resources.length);
  assert.equal(merged.find(item => item.id === 'res-cannula').stock, 80);
  assert.throws(() => importRows(resources, 'Colour\nblue'), /column for the name/);
});

test('user-defined fields: types, options, limits, conditions, parallel saves, statistics and SNOMED CT', () => {
  assert.deepEqual(seedAdminConfig.snomed, []);
  assert.deepEqual(snomedSeed(undefined), []);
  assert.throws(() => snomedSeed([testFinding, { ...testFinding, label: 'Duplicate' }]), /Duplicate/);
  assert.throws(() => snomedSeed([{ ...testFinding, conceptId: 'invalid' }]), /Concept ID/);
  const config = { ...seedAdminConfig, snomed: snomedSeed([testFinding]) }, woman = { sex: 'Female', age: 46 }, man = { sex: 'Male', age: 67 };
  const form = 'Admission anamnesis';
  assert.throws(() => checkFormSave({ form, values: { 'fld-alcohol': 4 }, versions: { 'fld-alcohol': 0 } }, { config, patient: man, stored: [] }), /required fields: Smoking status/);
  assert.deepEqual(checkFormSave({ form, values: { 'fld-smoking': 'Former', 'fld-symptoms': ['Fever', 'Pain'], 'fld-finding': testFinding.conceptId }, versions: { 'fld-smoking': 0, 'fld-symptoms': 0, 'fld-finding': 0 } }, { config, patient: man, stored: [] }), { 'fld-smoking': 'Former', 'fld-symptoms': ['Pain', 'Fever'], 'fld-finding': testFinding.conceptId });
  assert.throws(() => checkFormSave({ form, values: { 'fld-pregnant': 'No' }, versions: { 'fld-pregnant': 0 } }, { config, patient: man, stored: [] }), /unsupported/, 'female-only fields are not shown for men');
  assert.throws(() => checkFormSave({ form, values: { 'fld-smoking': 'Sometimes' }, versions: { 'fld-smoking': 0 } }, { config, patient: man, stored: [] }), /Smoking status/);
  assert.throws(() => checkFormSave({ form, values: { 'fld-smoking': 'Never', 'fld-alcohol': 500 }, versions: { 'fld-smoking': 0, 'fld-alcohol': 0 } }, { config, patient: man, stored: [] }), /between 0 and 200/);
  assert.throws(() => checkFormSave({ form, values: { 'fld-smoking': 'Never' }, versions: { 'fld-smoking': 0 } }, { config, patient: woman, stored: [] }), /Pregnancy possible/);
  // Someone else saved the smoking status meanwhile: another field still saves, the stale field conflicts.
  const stored = [{ fieldId: 'fld-smoking', value: 'Never', version: 2 }];
  assert.deepEqual(checkFormSave({ form, values: { 'fld-alcohol': 2 }, versions: { 'fld-alcohol': 0 } }, { config, patient: man, stored }), { 'fld-alcohol': 2 });
  assert.throws(() => checkFormSave({ form, values: { 'fld-smoking': 'Current' }, versions: { 'fld-smoking': 1 } }, { config, patient: man, stored }), error => error.status === 409);
  assert.deepEqual(fieldStatistics(config.fields[1], [{ fieldId: 'fld-alcohol', value: 2 }, { fieldId: 'fld-alcohol', value: 5 }]), { count: 2, min: 2, max: 5, mean: 3.5 });
  assert.deepEqual(fieldStatistics(config.fields[2], [{ fieldId: 'fld-symptoms', value: ['Pain', 'Fever'] }, { fieldId: 'fld-symptoms', value: ['Pain'] }]).counts, [['Pain', 2], ['Fever', 1]]);
  assert.deepEqual(searchSnomed(config, 'õppeleid').map(item => item.conceptId), [testFinding.conceptId]);
  assert.deepEqual(searchSnomed(config, testFinding.conceptId).map(item => item.label), [testFinding.label]);
});

test('only an administrator can save the optional terminology and the saved list takes precedence after restart', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const endpoint = '/admin/catalogues/snomed';
    const changes = { expectedVersion: 0, items: [testFinding] };
    assert.equal((await nurse(endpoint, 'POST', changes)).status, 403);
    assert.equal((await admin(endpoint, 'POST', changes)).status, 200);
    app.restart();
    const reader = await app.as('demo-jaana');
    const saved = (await reader('/workspace')).data.admin.config.snomed;
    assert.deepEqual(saved.map(item => item.conceptId), [testFinding.conceptId]);
  } finally { await app.close(); }
});

test('data-field drafts persist without changing clinical forms; publication preserves saved values and history', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const initial = (await admin('/workspace')).data.admin.config;
    assert.equal(initial.fieldDraft, null);
    assert.equal(initial.fieldDraftVersion, 0);
    const form = 'Nursing admission assessment';
    let response = await nurse('/forms/values', 'POST', { patientId: leo, encounterId: 'current', form, values: { 'fld-fall-risk': 'High', 'fld-temperature': 37.2 }, versions: { 'fld-fall-risk': 0, 'fld-temperature': 0 } });
    assert.equal(response.status, 200, response.data.error);
    const recorded = response.data.admin.formValues.filter(item => item.patientId === leo);
    const items = [...initial.fields.map(item => item.id === 'fld-temperature' ? { ...item, label: 'Arrival temperature (revised)', code: 'LOCAL|arrival-temperature' } : item), { label: 'Draft breathing score', form, type: 'Number', options: '', required: 'No', min: 0, max: 10, shownWhen: 'Always', code: 'LOCAL|breathing-score' }];
    response = await admin('/admin/catalogues/fields', 'POST', { items, expectedVersion: 0, expectedDraftVersion: 0, label: 'Ward assessment' });
    assert.equal(response.status, 200, response.data.error);
    const staged = response.data.admin.config;
    assert.deepEqual(staged.fields, initial.fields, 'Saving a draft leaves published definitions unchanged');
    assert.deepEqual(staged.history.fields, []);
    assert.deepEqual([staged.versions.fields, staged.fieldDraftVersion, staged.fieldDraft.version, staged.fieldDraft.baseVersion, staged.fieldDraft.label, staged.fieldDraft.savedBy], [0, 1, 1, 0, 'Ward assessment', 'Andres Mägi']);
    assert.ok(Number.isFinite(Date.parse(staged.fieldDraft.savedAt)));
    const added = staged.fieldDraft.items.find(item => item.label === 'Draft breathing score');
    assert.match(added.id, /^fields-\d+$/);
    response = await nurse('/workspace');
    assert.equal(Object.hasOwn(response.data.admin.config, 'fieldDraft'), false, 'Only administrators receive draft definitions');
    assert.equal(Object.hasOwn(response.data.admin.config, 'fieldDraftVersion'), false);
    assert.deepEqual(response.data.admin.config.fields, initial.fields);
    response = await nurse('/forms/values', 'POST', { patientId: leo, encounterId: 'current', form, values: { [added.id]: 4 }, versions: { [added.id]: 0 } });
    assert.equal(response.status, 400, 'A crafted clinical save cannot use a draft-only field');
    app.restart();
    response = await admin('/workspace');
    assert.deepEqual(response.data.admin.config.fieldDraft, staged.fieldDraft, 'Restart retains the saved draft');
    assert.deepEqual(response.data.admin.config.fields, initial.fields);
    assert.deepEqual(response.data.admin.formValues.filter(item => item.patientId === leo), recorded);
    response = await admin('/admin/catalogues/fields/publish', 'POST', { expectedVersion: 0, expectedDraftVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    const published = response.data.admin.config;
    assert.deepEqual([published.versions.fields, published.fieldDraftVersion, published.fieldDraft], [1, 2, null]);
    assert.deepEqual(published.fields, staged.fieldDraft.items);
    assert.deepEqual(published.history.fields.map(item => [item.version, item.label, item.count]), [[0, 'Demo seed', initial.fields.length], [1, 'Ward assessment', items.length]]);
    assert.deepEqual(response.data.admin.formValues.filter(item => item.patientId === leo), recorded, 'Publishing revised labels and codes never rewrites clinical values');
    response = await nurse('/forms/values', 'POST', { patientId: leo, encounterId: 'current', form, values: { [added.id]: 4 }, versions: { [added.id]: 0 } });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.admin.formValues.find(item => item.fieldId === added.id).value, 4, 'Published fields can receive clinical values');
    const savedAfterPublish = response.data.admin.formValues.filter(item => item.patientId === leo);
    response = await admin('/admin/catalogues/fields', 'POST', { items: published.fields.map(item => item.id === added.id ? { ...item, label: 'Breathing score, revised', code: 'LOCAL|revised-score' } : item), expectedVersion: 1, expectedDraftVersion: 2 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.admin.formValues.filter(item => item.patientId === leo), savedAfterPublish);
    response = await admin('/admin/catalogues/fields/publish', 'POST', { expectedVersion: 1, expectedDraftVersion: 3 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.admin.formValues.filter(item => item.patientId === leo), savedAfterPublish);
    app.restart();
    response = await admin('/workspace');
    assert.equal(response.data.admin.config.versions.fields, 2);
    assert.equal(response.data.admin.config.fieldDraftVersion, 4);
    assert.equal(response.data.admin.config.fieldDraft, null);
    assert.deepEqual(response.data.admin.formValues.filter(item => item.patientId === leo), savedAfterPublish);
  } finally { await app.close(); }
});

test('data-field save, restore and publish reject stale published and draft revisions', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres'), config = (await admin('/workspace')).data.admin.config;
    const save = body => admin('/admin/catalogues/fields', 'POST', { items: config.fields, ...body });
    const publish = body => admin('/admin/catalogues/fields/publish', 'POST', body);
    const restore = body => admin('/admin/catalogues/fields/restore', 'POST', { version: 0, ...body });
    assert.equal((await save({ expectedVersion: 0 })).status, 409, 'Draft revisions are required even on the first save');
    assert.equal((await publish({ expectedVersion: 0, expectedDraftVersion: 0 })).status, 400, 'There must be a saved draft to publish');
    assert.equal((await save({ expectedVersion: 0, expectedDraftVersion: 0 })).status, 200);
    for (const operation of [save, publish]) {
      assert.equal((await operation({ expectedVersion: 0, expectedDraftVersion: 0 })).status, 409);
      assert.equal((await operation({ expectedVersion: 1, expectedDraftVersion: 1 })).status, 409);
    }
    let response = await publish({ expectedVersion: 0, expectedDraftVersion: 1 });
    assert.equal(response.status, 200, response.data.error);
    assert.equal((await publish({ expectedVersion: 0, expectedDraftVersion: 1 })).status, 409, 'Publication cannot be replayed');
    assert.equal((await save({ expectedVersion: 1, expectedDraftVersion: 1 })).status, 409, 'Clearing a published draft never resets its revision');
    assert.equal((await save({ expectedVersion: 1, expectedDraftVersion: 2 })).status, 200);
    assert.equal((await restore({ expectedVersion: 1, expectedDraftVersion: 2 })).status, 409, 'Restore cannot overwrite a newer draft');
    assert.equal((await restore({ expectedVersion: 0, expectedDraftVersion: 3 })).status, 409);
    assert.equal((await restore({ expectedVersion: 1 })).status, 409);
    response = await restore({ expectedVersion: 1, expectedDraftVersion: 3 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual([response.data.admin.config.versions.fields, response.data.admin.config.fieldDraftVersion, response.data.admin.config.fieldDraft.label], [1, 4, 'Restored from version 0']);
    assert.deepEqual(response.data.admin.config.history.fields.map(item => item.version), [0, 1], 'Restore stages a draft without publishing a version');
    assert.equal((await save({ expectedVersion: 1, expectedDraftVersion: 3 })).status, 409);
    assert.equal((await publish({ expectedVersion: 1, expectedDraftVersion: 3 })).status, 409);
    response = await publish({ expectedVersion: 1, expectedDraftVersion: 4 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.admin.config.history.fields.map(item => [item.version, item.label]), [[0, 'Demo seed'], [1, ''], [2, 'Restored from version 0']]);
    assert.deepEqual([response.data.admin.config.fieldDraft, response.data.admin.config.fieldDraftVersion], [null, 5]);
    response = await admin('/admin/catalogues/fields/versions/1/delete', 'POST', { expectedVersion: 2 });
    assert.equal(response.status, 200, response.data.error);
    assert.deepEqual(response.data.admin.config.history.fields.map(item => item.version), [0, 2]);
    assert.equal(response.data.admin.config.fieldDraftVersion, 5);
    assert.equal((await admin('/admin/catalogues/templates/publish', 'POST', { expectedVersion: 0, expectedDraftVersion: 0 })).status, 404, 'Other catalogues retain their immediate-save lifecycle');
  } finally { await app.close(); }
});

test('only administrators manage field drafts and draft audit entries contain no unpublished definitions', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    const config = (await admin('/workspace')).data.admin.config;
    for (const route of ['/admin/catalogues/fields', '/admin/catalogues/fields/publish', '/admin/catalogues/fields/restore']) assert.equal((await nurse(route, 'POST', { items: config.fields, expectedVersion: 0, expectedDraftVersion: 0 })).status, 403);
    const items = config.fields.map((item, index) => index ? item : { ...item, label: 'Unpublished private field label' });
    let response = await admin('/admin/catalogues/fields', 'POST', { items, expectedVersion: 0, expectedDraftVersion: 0, label: 'Review draft' });
    assert.equal(response.status, 200, response.data.error);
    response = await admin('/admin/users/demo-jaana', 'PUT', { roles: ['nurse'], admin: false, headOf: null, grants: ['readLogs'], revokes: [] });
    assert.equal(response.status, 200, response.data.error);
    const log = await nurse('/admin/audit?types=adminCatalogue');
    assert.equal(log.status, 200, log.data.error);
    const draftEntries = log.data.entries.filter(item => item.action === 'admin.fields-draft-saved');
    assert.equal(draftEntries.length, 1);
    assert.equal(draftEntries[0].after.count, items.length);
    assert.equal(Object.hasOwn(draftEntries[0].after, 'items'), false);
    assert.equal(JSON.stringify(log.data).includes('Unpublished private field label'), false, 'Audit readers see draft metadata without draft definitions');
    response = await nurse('/workspace');
    assert.equal(Object.hasOwn(response.data.admin.config, 'fieldDraft'), false);
    assert.equal(response.data.admin.config.fields[0].label, config.fields[0].label);
    await admin('/admin/catalogues/fields/publish', 'POST', { expectedVersion: 0, expectedDraftVersion: 1 });
    const publishedLog = (await admin('/admin/audit?types=adminCatalogue')).data.entries;
    assert.ok(publishedLog.some(item => item.action === 'admin.catalogue-published' && item.after.version === 1));
    await admin('/admin/catalogues/fields/restore', 'POST', { version: 0, expectedVersion: 1, expectedDraftVersion: 2 });
    const restoreLog = (await admin('/admin/audit?types=adminCatalogue')).data.entries.find(item => item.action === 'admin.fields-draft-restored');
    assert.equal(restoreLog.after.version, 3);
    assert.equal(Object.hasOwn(restoreLog.after, 'items'), false);
  } finally { await app.close(); }
});

test('administrators version catalogues; forms, incidents and migration through the API', async () => {
  const app = await fixture();
  try {
    const alex = await app.as('demo-andres'), jamie = await app.as('demo-jaana');
    const first = await alex('/workspace');
    const { config } = first.data.admin;
    assert.equal(config.versions.templates, 0);
    assert.equal((await jamie('/admin/catalogues/templates', 'POST', { items: config.templates, expectedVersion: 0 })).status, 403);
    const edited = [...config.templates, { label: 'Discharge planning', documentType: 'nursing', body: 'Home situation:\nNeeds:', validFrom: '', validTo: '' }];
    let response = await alex('/admin/catalogues/templates', 'POST', { items: edited, expectedVersion: 0, label: 'Winter 2026' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal((await alex('/admin/catalogues/templates', 'POST', { items: edited, expectedVersion: 0 })).status, 409);
    const history = response.data.admin.config.history.templates;
    assert.deepEqual(history.map(item => [item.version, item.label]), [[0, 'Demo seed'], [1, 'Winter 2026']]);
    response = await alex('/admin/catalogues/templates/restore', 'POST', { version: 0, expectedVersion: 1 });
    assert.equal(response.status, 200);
    assert.equal(response.data.admin.config.templates.length, config.templates.length);
    response = await alex('/admin/catalogues/templates/versions/1/delete', 'POST', { expectedVersion: 2 });
    assert.deepEqual(response.data.admin.config.history.templates.map(item => item.version), [0, 2]);
    assert.equal((await alex('/admin/catalogues/templates/versions/2/delete', 'POST', { expectedVersion: 2 })).status, 400, 'the current version stays');

    // Service codes: a price change keeps the old one for earlier dates.
    const services = response.data.admin.config.services.map(item => item.id === 'visit-outpatient' ? { ...item, codes: '3012', price: 33 } : item);
    response = await alex('/admin/catalogues/services', 'POST', { items: services, expectedVersion: 0 });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const visit = response.data.admin.config.services.find(item => item.id === 'visit-outpatient');
    assert.equal(visit.history.length, 1);

    // Forms: nurse saves one field, a doctor another, in parallel; required and stale fields are refused.
    const form = 'Nursing admission assessment', body = values => ({ patientId: leo, encounterId: 'current', form, ...values });
    assert.equal((await jamie('/forms/values', 'POST', body({ values: { 'fld-temperature': 37.2 }, versions: { 'fld-temperature': 0 } }))).status, 400, 'fall risk is required');
    response = await jamie('/forms/values', 'POST', body({ values: { 'fld-fall-risk': 'High', 'fld-temperature': 37.2 }, versions: { 'fld-fall-risk': 0, 'fld-temperature': 0 } }));
    assert.equal(response.status, 200, JSON.stringify(response.data));
    response = await alex('/forms/values', 'POST', body({ values: { 'fld-assessed': '2026-12-04T09:00:00+02:00' }, versions: { 'fld-assessed': 0 } }));
    assert.equal(response.status, 200);
    assert.equal((await alex('/forms/values', 'POST', body({ values: { 'fld-fall-risk': 'Low' }, versions: { 'fld-fall-risk': 0 } }))).data.code, 'version_conflict');
    const saved = response.data.admin.formValues.filter(item => item.patientId === leo);
    assert.deepEqual(saved.map(item => [item.fieldId, item.value, item.by]), [['fld-fall-risk', 'High', 'Jaana Ilves'], ['fld-temperature', 37.2, 'Jaana Ilves'], ['fld-assessed', '2026-12-04T07:00:00.000Z', 'Andres Mägi']]);
    assert.equal(saved[1].code, 'LOINC|8310-5');
    assert.equal((await (await app.as('demo-kai'))('/forms/values', 'POST', body({ values: { 'fld-temperature': 37 }, versions: { 'fld-temperature': 1 } }))).status, 403);

    // Incidents: any staff member reports, administrators review, close and send; others see only their own.
    const incident = { patientId: maya, encounterId: 'current', typeId: 'inc-fall', time: '2026-12-04T07:30:00.000Z', harm: 'Minor harm', description: 'Found on the floor beside the bed.', action: 'Checked by the doctor.' };
    assert.equal((await jamie('/incidents', 'POST', { ...incident, harm: 'Catastrophic' })).status, 400);
    response = await jamie('/incidents', 'POST', incident);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const [reported] = response.data.admin.incidents;
    assert.equal(reported.status, 'Reported');
    assert.deepEqual([reported.unit, reported.related], ['Ward 4B', null], 'The unit comes from the patient without retyping');
    assert.equal((await jamie('/incidents', 'POST', { ...incident, relatedId: 'medication:leo-med' })).status, 400, 'Only the patient\'s own medicines and orders');
    const named = (await jamie('/incidents', 'POST', { ...incident, unit: 'Corridor', relatedId: 'medication:med-ondansetron' })).data.admin.incidents.find(item => item.related);
    assert.deepEqual([named.unit, named.related.id], ['Corridor', 'medication:med-ondansetron']);
    const correctionPath = `/incidents/${reported.id}/correct-time`;
    const correction = { expectedVersion: 1, time: '2026-12-04T07:26:00.000Z', reason: 'Verified against the bedside clock.' };
    const other = await app.as('demo-piret');
    assert.equal((await other(correctionPath, 'POST', correction)).status, 404);
    const radiologist = await app.as('demo-indrek');
    const restrictedChart = (await radiologist('/workspace')).data.records.find(record => record.restricted);
    assert.ok(restrictedChart, 'The fixture includes a chart the radiologist cannot read');
    assert.equal((await radiologist('/incidents', 'POST', { ...incident, patientId: restrictedChart.patient.id, encounterId: null })).status, 403);
    assert.equal((await jamie(correctionPath, 'POST', { ...correction, reason: '  ' })).status, 400);
    assert.equal((await jamie(correctionPath, 'POST', { ...correction, time: '2026-12-04T07:26:00' })).status, 400);
    assert.equal((await jamie(correctionPath, 'POST', { ...correction, time: incident.time })).status, 400);
    assert.equal((await jamie(correctionPath, 'POST', { ...correction, harm: 'No harm' })).status, 400);
    response = await jamie(correctionPath, 'POST', correction);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const amended = response.data.admin.incidents.find(item => item.id === reported.id);
    assert.deepEqual([amended.time, amended.version, amended.status, amended.description], [correction.time, 2, 'Reported', incident.description]);
    const [{ at: correctedAt, ...logEntry }] = amended.log;
    assert.ok(Date.parse(correctedAt) >= Date.parse(reported.reportedAt));
    assert.deepEqual(logEntry, {
      action: 'correct-time', by: reported.reportedBy, byId: reported.reportedById,
      previousTime: incident.time, correctedTime: correction.time, note: correction.reason,
    });
    assert.equal((await jamie(correctionPath, 'POST', correction)).status, 409);
    assert.equal((await jamie(`/incidents/${reported.id}/review`, 'POST', { expectedVersion: 1 })).status, 403);
    assert.equal((await alex(`/incidents/${reported.id}/close`, 'POST', { expectedVersion: 2, note: 'x' })).status, 409);
    assert.equal((await alex(`/incidents/${reported.id}/review`, 'POST', { expectedVersion: 2, note: 'Bed rails reviewed.' })).status, 200);
    const secondCorrection = { ...correction, expectedVersion: 3, time: '2026-12-04T07:25:00.000Z' };
    assert.equal((await jamie(correctionPath, 'POST', secondCorrection)).status, 409);
    assert.equal((await alex(correctionPath, 'POST', secondCorrection)).status, 200);
    assert.equal((await alex(`/incidents/${reported.id}/send`, 'POST', { expectedVersion: 4 })).status, 409, 'close first');
    assert.equal((await alex(`/incidents/${reported.id}/close`, 'POST', { expectedVersion: 4, note: 'Night-time check rounds added.' })).status, 200);
    assert.equal((await alex(correctionPath, 'POST', { ...secondCorrection, expectedVersion: 5 })).status, 409);
    response = await alex(`/incidents/${reported.id}/send`, 'POST', { expectedVersion: 5 });
    assert.match(response.data.admin.incidents[0].registry.messageId, /^PSR-DEMO-\d{6}$/);
    assert.equal((await other('/workspace')).data.admin.incidents.length, 0);

    // Reset removes form values and incidents but keeps the configuration.
    response = await alex('/reset', 'POST', { reason: 'Test reset' });
    assert.equal(response.data.admin.formValues.length + response.data.admin.incidents.length, 0);
    assert.equal(response.data.admin.config.versions.templates, 2);

    // An older saved catalogue (no schema tag, fewer fields) still loads after an update.
    const db = new PostgresDatabase(app.databasePath);
    db.prepare('INSERT INTO admin_config (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run('fields', JSON.stringify({ id: 'fields', items: [{ id: 'old', label: 'Old field', form: 'Old form', type: 'Text' }], version: 1 }));
    db.close();
    app.restart();
    const [old] = (await alex('/workspace')).data.admin.config.fields;
    assert.deepEqual([old.label, old.required, old.shownWhen, old.options], ['Old field', 'No', 'Always', '']);
  } finally { await app.close(); }
});

test('a full classification release fits one catalogue save; overlapping validity of one code is still refused', () => {
  const release = Array.from({ length: 12000 }, (_, i) => ({ label: `Code ${i}`, code: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i % 26] + String(Math.floor(i / 260)).padStart(2, '0') + '.' + (Math.floor(i / 26) % 10), et: `Kood ${i}`, release: 'ICD-10 2027', validFrom: '2027-01-01', validTo: '' }));
  assert.equal(checkItems('diagnosisCodes', release).length, 12000);
  assert.equal(overlapping([{ code: 'J18.9', validFrom: '', validTo: '2026-12-31' }, { code: 'I10', validFrom: '', validTo: '' }, { code: 'J18.9', validFrom: '2027-01-01', validTo: '' }]), false);
  assert.equal(overlapping([{ code: 'J18.9', validFrom: '2027-01-01', validTo: '' }, { code: 'J18.9', validFrom: '', validTo: '' }, { code: 'J18.9', validFrom: '2026-12-01', validTo: '2026-12-31' }]), true);
  assert.throws(() => checkItems('diagnosisCodes', [...release, ...release.slice(0, 8001)]), /20000/);
});

test('unchanged diagnosis releases are omitted only for a matching tab tag; writes, restore, reset and restart refresh it', async () => {
 const app=await fixture();try{
  const doctor=await app.as('demo-andres'),cached=(route,method,body,tag)=>doctor(route,method,body,'clinician',{'X-EHR-Diagnosis-Catalogue':tag});
  const initial=(await doctor('/workspace')).data.admin,seedTag=initial.diagnosisCodesTag;
  const release=Array.from({length:12000},(_,i)=>({label:`Code ${i}`,code:'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i%26]+String(Math.floor(i/260)).padStart(2,'0')+'.'+(Math.floor(i/26)%10),et:`Kood ${i}`,release:'Demo full release',validFrom:'',validTo:''}));
  let response=await cached('/admin/catalogues/diagnosisCodes','POST',{items:release,expectedVersion:0,label:'Full release'},seedTag);
  assert.equal(response.status,200,response.data.error);let full=response.data,tag=full.admin.diagnosisCodesTag;
  assert.equal(full.admin.config.diagnosisCodes.length,12000);assert.notEqual(tag,seedTag);
  response=await cached('/workspace','GET',undefined,tag);assert.equal(response.status,200);assert.ok(!Object.hasOwn(response.data.admin.config,'diagnosisCodes'));
  const fullBytes=Buffer.byteLength(JSON.stringify(full)),cachedBytes=Buffer.byteLength(JSON.stringify(response.data));assert.ok(cachedBytes<fullBytes/3);
  console.log(JSON.stringify({diagnosisCatalogueRows:12000,workspaceBytes:fullBytes,cachedWorkspaceBytes:cachedBytes,reductionPercent:Math.round((1-cachedBytes/fullBytes)*100)}));
  response=await cached('/notes','POST',{patientId:maya,encounterId:'current',kind:'clinical',body:'Catalogue cache mutation check'},tag);assert.equal(response.status,200,response.data.error);assert.ok(!Object.hasOwn(response.data.admin.config,'diagnosisCodes'),'Ordinary saves also omit the unchanged release');
  assert.equal((await doctor('/workspace')).data.admin.config.diagnosisCodes.length,12000,'Clients without a tag retain the full response');
  const items=full.admin.config.diagnosisCodes.map((item,i)=>i?item:{...item,label:'Changed code'});
  response=await cached('/admin/catalogues/diagnosisCodes','POST',{items,expectedVersion:1},tag);assert.equal(response.status,200,response.data.error);assert.equal(response.data.admin.config.diagnosisCodes[0].label,'Changed code');assert.notEqual(response.data.admin.diagnosisCodesTag,tag);tag=response.data.admin.diagnosisCodesTag;
  response=await cached('/admin/catalogues/diagnosisCodes/restore','POST',{version:1,expectedVersion:2},tag);assert.equal(response.status,200,response.data.error);assert.equal(response.data.admin.config.diagnosisCodes[0].label,'Code 0');assert.notEqual(response.data.admin.diagnosisCodesTag,tag);tag=response.data.admin.diagnosisCodesTag;
  app.restart();response=await cached('/workspace','GET',undefined,tag);assert.equal(response.status,200);assert.equal(response.data.admin.config.diagnosisCodes.length,12000);assert.notEqual(response.data.admin.diagnosisCodesTag,tag);tag=response.data.admin.diagnosisCodesTag;
  response=await cached('/reset','POST',{reason:'Catalogue lifecycle test'},tag);assert.equal(response.status,200,response.data.error);assert.notEqual(response.data.admin.diagnosisCodesTag,tag);assert.equal(response.data.admin.config.versions.diagnosisCodes,3);assert.equal(response.data.admin.config.diagnosisCodes.length,12000);
  response=await cached('/workspace','GET',undefined,tag);assert.equal(response.status,200);assert.ok(Array.isArray(response.data.admin.config.diagnosisCodes),'An unchanged numeric catalogue version cannot reuse a pre-reset tag');
 }finally{await app.close();}
});

test('the ward list follows the organisation structure; wards stay in departments and fixed units keep their name', async () => {
  const { departments, wardStructure, useWardStructure, getWardBeds, locatedIn } = await import('../ehr/wards.js');
  const sample = structuredClone(departments), units = seedAdminConfig.orgUnits, config = { ...seedAdminConfig };
  assert.deepEqual(wardStructure(units), sample, 'The seeded structure gives the sample ward list');
  const check = items => checkItems('orgUnits', items, { config, people: staff });
  assert.equal(check([...units, { label: 'Ward 5C', type: 'Ward', parent: 'medicine', staff: '' }]).length, units.length + 1);
  assert.throws(() => check([...units, { label: 'Ward 5C', type: 'Ward', parent: 'internal-centre', staff: '' }]), /must be part of a department/);
  assert.throws(() => check(units.filter(unit => unit.id !== 'ed')), /Emergency department/);
  assert.throws(() => check(units.map(unit => unit.id === 'icu' ? { ...unit, label: 'Intensive care' } : unit)), /ICU/);
  assert.throws(() => check(units.map(unit => unit.id === 'recovery' ? { ...unit, type: 'Clinic' } : unit)), /Recovery/);
  assert.throws(() => check(units.map(unit => unit.id === 'emergency' ? { ...unit, type: 'Centre' } : unit)), /must be part of a department/);
  try {
    useWardStructure([...units, { id: 'ward-5c', label: 'Ward 5C', type: 'Ward', parent: 'medicine', staff: '' }]);
    assert.deepEqual(departments.find(item => item.id === 'medicine').wards.map(ward => ward.id), ['4b', '4a', 'ward-5c']);
    assert.deepEqual(getWardBeds('ward-5c', []), [], 'A new ward starts without beds');
    assert.ok(locatedIn('Ward 5C', { id: 'ward-5c', label: 'Ward 5C' }) && locatedIn('5C', { id: 'ward-5c', label: 'Ward 5C' }) && !locatedIn('Ward 5', { id: 'ward-5c', label: 'Ward 5C' }));
    useWardStructure([]);
    assert.ok(departments.some(item => item.wards.some(ward => ward.id === 'ward-5c')), 'An empty structure leaves the wards as they are');
  } finally { useWardStructure(units); }
  assert.deepEqual(departments, sample);
  // A structure saved before wards came from it keeps every sample ward on upgrade; a later save may remove one.
  const older = units.filter(unit => !['4a', 'palliative-care', 'hospice'].includes(unit.id));
  assert.deepEqual(migrateCatalogue('orgUnits', older, 3).filter(unit => !older.some(item => item.id === unit.id)).map(unit => unit.id).sort(), ['4a', 'hospice', 'palliative-care']);
  assert.equal(migrateCatalogue('orgUnits', older, 4).length, older.length);
  // A structure saved before hospitals had a level takes the sample levels; a later save keeps what it says.
  const unlevelled = units.map(({ level, ...unit }) => unit);
  assert.deepEqual(migrateCatalogue('orgUnits', unlevelled, 4).filter(unit => unit.level).map(unit => [unit.id, unit.level]), [['central', 'Regional hospital'], ['lakeside', 'General hospital']]);
  assert.ok(migrateCatalogue('orgUnits', unlevelled, 5).every(unit => unit.level === ''));
  // A structure saved before the psychiatric department gains it with its ward and clinic.
  const psychiatric = ['psychiatry', 'psych', 'clinic-psychiatry'], beforePsychiatry = units.filter(unit => !psychiatric.includes(unit.id));
  assert.deepEqual(migrateCatalogue('orgUnits', beforePsychiatry, 10).slice(beforePsychiatry.length).map(unit => unit.id), psychiatric);
  assert.equal(migrateCatalogue('orgUnits', beforePsychiatry, 11).length, beforePsychiatry.length);
});

test('administrators add wards in the organisation structure; wards and departments in use stay', async () => {
  const app = await fixture();
  const { useWardStructure, useWardLayouts, getWardBeds } = await import('../ehr/wards.js');
  try {
    const admin = await app.as('demo-andres'), head = await app.as('demo-siim');
    let config = (await admin('/workspace')).data.admin.config;
    const save = items => admin('/admin/catalogues/orgUnits', 'POST', { items, expectedVersion: config.versions.orgUnits });
    const saved = response => { assert.equal(response.status, 200, response.data.error); config = response.data.admin.config; return response; };
    saved(await save([...config.orgUnits, { label: 'Ward 5C', type: 'Ward', parent: 'medicine', staff: '' }]));
    const ward = config.orgUnits.find(unit => unit.label === 'Ward 5C');
    assert.equal((await head(`/wards/${ward.id}/rooms`, 'PUT', { rooms: [{ label: '1', kind: 'patient', x: 0, y: 0, w: 20, h: 40 }], before: [] })).status, 200, 'The department head draws the new ward from a blank plan');
    assert.equal((await head(`/wards/${ward.id}/beds`, 'POST', { number: '1', x: 10, y: 20 })).status, 200);
    let response = saved(await admin('/patients/DEMO-2051/details/location', 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 5C', bed: '1' } }));
    useWardStructure(config.orgUnits); useWardLayouts(response.data.wardLayouts);
    assert.equal(getWardBeds(ward.id, response.data.records)[0].patient?.id, 'DEMO-2051', 'The new ward takes patients');
    const without = id => config.orgUnits.filter(unit => unit.id !== id);
    assert.equal((await save(without(ward.id))).status, 409, 'A ward with a patient stays');
    assert.equal((await save(config.orgUnits.map(unit => unit.id === ward.id ? { ...unit, label: 'Ward 5D' } : unit))).status, 409, 'A ward with a patient keeps its name');
    assert.equal((await save(without('4b'))).status, 409);
    saved(await admin('/patients/DEMO-2051/details/location', 'PUT', { value: { setting: 'Inpatient', ward: 'Ward 4B', bed: '17-2' } }));
    saved(await save(config.orgUnits.map(unit => unit.id === ward.id ? { ...unit, label: 'Ward 5D' } : unit)));
    saved(await save(without(ward.id)));
    assert.ok(!config.orgUnits.some(unit => unit.id === ward.id));

    // A department someone heads stays until the head is moved.
    saved(await save([...config.orgUnits, { label: 'Cardiology', type: 'Department', parent: 'central', staff: '' }]));
    const cardiology = config.orgUnits.find(unit => unit.label === 'Cardiology');
    saved(await save([...config.orgUnits, { label: 'Ward 6A', type: 'Ward', parent: cardiology.id, staff: '' }]));
    assert.equal((await admin('/admin/users/demo-anneli', 'PUT', { role: 'doctor', admin: false, headOf: cardiology.id })).status, 200, 'A new department can be given a head');
    const withoutCardiology = () => config.orgUnits.filter(unit => unit.id !== cardiology.id && unit.parent !== cardiology.id);
    assert.equal((await save(withoutCardiology())).status, 409);
    assert.equal((await admin('/admin/users/demo-anneli', 'PUT', { role: 'doctor', admin: false, headOf: null })).status, 200);
    saved(await save(withoutCardiology()));
  } finally { useWardStructure(seedAdminConfig.orgUnits); useWardLayouts({}); await app.close(); }
});
