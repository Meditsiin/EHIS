// Exercise the packaged UI against an isolated fictional database.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTestSite, removeTestSite } from './test-site.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

const full = process.argv.includes('--full');
const prompt = full && process.argv.includes('--prompt');
const directory = await createTestSite(path.join(tmpdir(), 'ehr-catalogues-'));
const password = randomBytes(24).toString('hex');
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name === 'EHR_POSTGRES_URL' || !/^EHR_/i.test(name)));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--dist', '--port', '0'], {
  env: { ...env, HOST: '127.0.0.1', EHR_ENVIRONMENT: 'demo', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_PRIVATE_CATALOGUE_DIR: directory,
    EHR_DEMO_PASSWORD: password, EHR_CATALOGUES: full ? 'full' : 'sample', ...(prompt && { EHR_CATALOGUE_PASSWORD: password }) },
  windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
});
let browser;
try {
  let address;
  for await (const chunk of server.stdout.iterator({ destroyOnReturn: false })) {
    address = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (address) break;
  }
  assert.ok(address, 'Demo did not start');
  assert.equal((await fetch(address + '/healthz')).status, 200);
  assert.equal((await fetch(address)).status, prompt ? 401 : 200);
  assert.equal((await fetch(address + '/portal/')).status, prompt ? 401 : 200);
  assert.equal((await fetch(address + '/catalogues.json')).status, prompt ? 401 : 404);
  browser = await chromium.launch({ channel: 'msedge' });
  const context = await browser.newContext(prompt ? { httpCredentials: { username: 'demo', password } } : {});
  const page = await context.newPage();
  const errors = [], requests = [];
  page.setDefaultTimeout(30000);
  page.on('request', req => requests.push(new URL(req.url()).pathname));
  page.on('pageerror', e => console.error(e.message));
  page.on('response', r => { if (r.status() >= 400 && r.status() !== 401) console.error(r.status(), r.url()); });
  const endpoint = address + '/api/ehr/catalogues/search';
  const post = data => page.request.post(endpoint, { data });
  assert.equal((await post({ kind: 'systems' })).status(), 401);

  page.on('pageerror', e => errors.push(e.message));
  await page.goto(address);
  const login = await page.request.post(address + '/api/ehr/session', { data: { userId: 'demo-andres', password } });
  assert.equal(login.status(), 200);
  const workspace = await login.json();
  assert.deepEqual(workspace.admin.config.snomed, []);
  assert.ok(workspace.catalogueSelections);
  assert.ok(Buffer.byteLength(JSON.stringify(workspace.catalogueSelections)) < 32768);
  assert.ok((workspace.admin?.config?.diagnosisCodes || []).length < 500);
  await page.reload();
  await page.locator('#patient-search').waitFor();
  for (const asset of ['/catalogues.json', '/reference/rhk10.json', '/national-products.js', '/ehis-snomed.json', '/ehis-lab-tariffs.json']) {
    assert.ok([403, 404].includes((await page.request.get(address + asset)).status()), asset);
  }
  assert.ok(!requests.some(url => url.includes('/catalogues') || url.endsWith('/catalogue-samples.js')));
  const search = async data => {
    const response = await post(data);
    assert.equal(response.status(), 200, await response.text().then(text => text.slice(0, 100)));
    return response.json();
  };
  const meta = await search({ kind: 'systems' });
  assert.equal(meta.systems.length, full ? 103 : 6);
  assert.ok(meta.systems.every(item => !('rows' in item)));
  const first = await search({ kind: 'reference', system: 'rhk10' });
  assert.ok(first.rows.length <= 25);
  if (full) {
    const next = await search({ kind: 'reference', system: 'rhk10', page: 1 });
    assert.ok(first.total > 37000 && next.rows.length === 25 && next.rows[0][0] !== first.rows[0][0]);
  }
  const products = await search({ kind: 'products' });
  assert.ok(products.rows.length <= 12 && products.total >= (full ? 8000 : 2));
  assert.equal((await post({ kind: 'products', page: -1 })).status(), 400);
  assert.equal((await post({ kind: 'reference', system: 'unknown' })).status(), 400);
  assert.equal((await search({ kind: 'tariff', query: '6301' })).rows[0].id, 'tk-6301');
  assert.equal((await search({ kind: 'rfk', query: 'd450' })).rows[0][0], 'd450');
  assert.equal((await search({ kind: 'ncsp-primary', query: 'AAA00' })).rows[0][0], 'AAA00');
  assert.ok((await search({ kind: 'lab', query: '718-7' })).rows.includes('panel:fbc'));
  assert.ok((await search({ kind: 'imaging', query: 'MRI brain contrast' })).rows.length);
  await clickChartControl(page.locator('[data-patient-scope="all"]'));
  await page.locator('[data-patient="DEMO-2048"]').first().click();
  await page.locator('.care-nav [data-care="chart"]').click();
  await page.locator('[data-dx-new]').first().click();
  await page.locator('#dx-search').fill('wrong');
  await page.locator('#dx-search').fill('a009');
  await page.locator('[data-dx-pick="A00.9"]').click();
  assert.equal(await page.locator('#dx-code').inputValue(), 'A00.9');
  await page.locator('button[form="dx-form"][type="submit"]').click();
  await page.locator('#dx-form').waitFor({ state: 'detached' });
  const saved = await (await page.request.get(address + '/api/ehr/workspace')).json();
  assert.ok(saved.catalogueSelections.rhk10.some(item => item.code === 'A00.9'));
  await page.locator('[data-orders="new"]').first().click();
  await page.locator('[data-order-section="services"]').click();
  await page.locator('[data-order-branch]').first().waitFor();
  assert.equal(await page.locator('[data-catalogue-item="service:services-spirography"]').count(), full ? 0 : 1);
  await page.locator('[data-order-section="laboratory"]').click();
  await page.locator('#order-options [data-order-group="blood"]').waitFor();
  assert.ok(await page.locator('#order-search').isVisible());
  assert.equal(await page.locator('[data-order-section="laboratory"]').getAttribute('aria-pressed'), 'true');
  await page.locator('#order-search').fill('culture');
  assert.equal(await page.locator('[data-order-test="culture"]').count(), full ? 0 : 1);
  await page.locator('[data-order-section="all"]').click();
  await page.locator('#catalogue-search').fill('6301');
  await page.locator('[data-catalogue-item="service:tk-6301"]').click();
  assert.equal(await page.locator('#service-id').inputValue(), 'tk-6301');
  assert.equal(await page.locator('#service-id option[value="services-spirography"]').count(), full ? 0 : 1);
  await page.locator('#service-id-search').fill('7551');
  await page.locator('[data-choice-value="tk-7551"]').click();
  assert.equal(await page.locator('#service-id').inputValue(), 'tk-7551');
  await page.locator('[data-action="close-dialog"]').first().click();
  if (full) {
    await page.locator('[data-orders="new"]').first().click();
    await page.locator('#catalogue-search').fill('58410-2');
    await page.locator('[data-catalogue-item="lab:panel:fbc"]').click();
    await page.locator('[data-remove-test~="hb"]').waitFor();
    await page.locator('[data-action="close-dialog"]').first().click();
  }
  await page.locator('.care-nav [data-care="lab"]').click();
  await page.locator('[data-order="new"]').click();
  const group = page.locator('#order-group'), list = page.locator('#order-options');
  const routing = page.locator('#order-lab-route');
  assert.equal(await routing.inputValue(), 'in-house');
  const blood = list.locator('[data-order-group="blood"] > summary');
  await blood.waitFor();
  assert.equal(await list.locator('details[open],.order-option').count(), 0);
  await blood.click();
  await list.locator('[data-panel-id="fbc"]').waitFor();
  assert.equal(await list.locator('[data-lab-route="in-house"]').count(), 0);
  await blood.click();
  assert.equal(await list.locator('details[open]').count(), 0);
  await page.locator('[data-order-tab="panels"]').click();
  assert.equal(await list.locator('[data-panel-id^="fbc"],[data-panel-id="crp"],[data-panel-id="creagfr"]').count(), 0);
  const ward = list.locator('[data-panel-id="ward"]');
  await ward.click();
  assert.equal(await page.locator('#draft-components .order-chip').count(), 6);
  assert.equal(await page.locator('[data-remove-test~="creatinine"][data-remove-test~="egfr"]').count(), 1);
  await ward.click();
  await page.locator('[data-order-tab="all"]').click();
  await group.selectOption('immunology');
  const ttg = page.locator('[data-order-test="ttgiga"]');
  await ttg.check();
  assert.equal(await page.locator('#draft-priority').inputValue(), 'routine');
  await page.locator('#draft-priority').selectOption('some');
  const cito = page.locator('[data-cito-test="ttgiga"]');
  assert.equal(await cito.isChecked(), false);
  await cito.check();
  if (full) await routing.selectOption('external');
  await group.selectOption('microbiology');
  if (full) {
    await list.locator('[data-order-test^="elhr-"]').first().waitFor();
    assert.equal(await list.locator('[data-order-test="culture"]').count(), 0);
    await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
    await list.locator('[data-order-test]').nth(40).waitFor();
    assert.equal(await group.inputValue(), 'microbiology');
  } else await page.locator('[data-order-test="culture"]').waitFor();
  assert.equal(await ttg.count(), 0);
  assert.equal(await cito.isChecked(), true);
  await page.locator('[data-remove-test="ttgiga"]').click();
  if (full) await routing.selectOption('in-house');
  await group.selectOption('immunology');
  await ttg.check();
  assert.equal(await cito.isChecked(), false);
  await ttg.uncheck();
  await group.selectOption('blood');
  const counts = list.locator('[data-panel-id^="fbc"]');
  await counts.nth(2).waitFor();
  assert.equal(await list.locator('[data-order-test="hb"],[data-order-test="wbc"]').count(), 0);
  for (const id of ['fbc', 'fbcdiff', 'fbcdiffret', 'fbc']) {
    await list.locator(`[data-panel-id="${id}"]`).click();
    assert.deepEqual(await list.locator('[data-panel-id^="fbc"][aria-pressed="true"]').evaluateAll(buttons => buttons.map(button => button.dataset.panelId)), [id]);
    assert.equal(await page.locator('[data-remove-test~="hb"]').count(), 1);
    assert.equal(await page.locator('[data-remove-test~="ret"]').count(), Number(id === 'fbcdiffret'));
  }
  await list.locator('[data-panel-id="fbc"]').click();
  for (const query of ['eGFR', 'creatinine']) {
    await page.locator('#order-search').fill(query);
    const pair = list.locator('[data-panel-id="creagfr"]');
    await pair.click();
    assert.equal(await page.locator('[data-remove-test~="creatinine"][data-remove-test~="egfr"]').count(), 1);
    assert.equal(await list.locator('[data-order-test="egfr"],[data-order-test="creatinine"]').count(), 0);
    await pair.click();
  }
  await page.locator('[data-order-tab="elhr"]').click();
  assert.equal(await routing.inputValue(), '');
  await list.locator('[data-order-group="immunology"] > summary').waitFor();
  assert.equal(await list.locator('details[open]').count(), 0);
  if (full) {
    await group.selectOption('immunology');
    const options = list.locator('.order-option');
    await options.nth(39).waitFor();
    assert.equal(await options.count(), 40);
    await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
    await options.nth(40).waitFor();
    const loaded = await options.count();
    const later = options.nth(40).locator('input');
    await later.check();
    assert.ok(await list.evaluate(element => element.scrollTop > 0));
    assert.equal(await options.count(), loaded);
    await later.uncheck();
  }
  await routing.selectOption('in-house');
  for (const id of ['ana', 'anca']) {
    await page.locator('#order-search').fill(id);
    await page.locator(`[data-order-test="${id}"]`).check();
    assert.equal(await list.locator('[data-lab-route="external"]').count(), 0);
  }
  if (full) {
    await routing.selectOption('external');
    await page.locator('#order-search').fill('ELHR-4897');
    await page.locator('[data-order-test="elhr-ELHR-4897"]').check();
    assert.equal(await list.locator('[data-lab-route="in-house"]').count(), 0);
    assert.ok(await page.locator('#draft-external').isVisible());
  }
  await page.locator('#draft-indication').fill('Review\nRepeat specimen');
  await page.locator('[data-action="confirm-order"]').click();
  await page.locator('#draft-components').waitFor({ state: 'hidden' });
  const ordered = await (await page.request.get(address + '/api/ehr/workspace')).json();
  const antibodies = ordered.orders.findLast(order => order.testIds.join() === 'ana,anca');
  assert.equal(antibodies.priority, 'routine');
  assert.equal(antibodies.indication, 'Review\nRepeat specimen');
  assert.deepEqual(antibodies.urgentTestIds || [], []);
  assert.equal(antibodies.labRoute, 'in-house');
  if (full) {
    assert.ok(ordered.catalogueSelections.laboratory.some(([code]) => code === 'ELHR-4897'));
    const external = ordered.orders.findLast(order => order.testIds.includes('elhr-ELHR-4897'));
    assert.equal(external.labRoute, 'external');
    const lab = await browser.newPage({ httpCredentials: { username: 'demo', password } });
    lab.on('pageerror', e => errors.push(e.message));
    assert.equal((await lab.request.post(address + '/api/ehr/session', { data: { userId: 'demo-anneli', password } })).status(), 200);
    await lab.goto(address);
    await lab.locator('#staff-lab-route').selectOption('external');
    assert.equal(await lab.locator(`[data-staff-item="order:${antibodies.patientId}:${antibodies.id}"]`).count(), 0);
    const id = 'order:' + external.patientId + ':' + external.id;
    await lab.locator(`[data-staff-item="${id}"]`).click();
    await lab.locator('#staff-status').selectOption('Specimen received');
    await lab.locator('#staff-partner-lab').selectOption('south');
    await lab.locator('[data-action="save-staff"]').click();
    await lab.locator('#result-elhr').fill('Demo reference laboratory report');
    await lab.locator('[data-lab-result="release"]').click();
    await lab.locator('[data-lab-result="release"]').waitFor({ state: 'hidden' });
    const updated = await (await page.request.get(address + '/api/ehr/workspace')).json();
    assert.equal(updated.labResults.find(row => row.id === id).external.labId, 'south');
    await lab.close();
  }
  await page.locator('[data-ops-module="help"]').first().click();
  await clickChartControl(page.locator('[data-reference-browser]'));
  await page.locator('#reference-page tbody tr').first().waitFor();
  if (full) {
    await page.locator('#reference-page [data-step="1"]').click();
    await page.locator('#reference-page [data-step="-1"]:enabled').waitFor();
  }
  await page.locator('#reference-query').fill('A00.9');
  await page.locator('#reference-page strong').filter({ hasText: 'A00.9' }).first().waitFor();
  await page.locator('#reference-system-search').fill('Ravimiregister');
  await page.locator('[data-choice-value="ravimiregister"]').click();
  await page.locator('#reference-query').fill(full ? '1076161' : 'DEMO001');
  await page.locator('#reference-page .mc-products').getByText(full ? /1076161/ : /DEMO001/).first().waitFor();
  // Check the actual Estonian controls, including narrow single-column layouts.
  await page.evaluate(() => localStorage.setItem('ehis.language', 'et'));
  await page.reload();
  await clickChartControl(page.locator('[data-patient-scope="all"]'));
  await page.locator('[data-patient="DEMO-2048"]').first().click();
  await page.locator('.care-nav [data-care="lab"]').click();
  await page.locator('[data-order="new"]').click();
  await blood.waitFor();
  assert.match(await blood.innerText(), /Kliiniline veri \(\d+\)/);
  assert.equal(await routing.locator('option:checked').innerText(), 'Haiglasisene');
  assert.equal(await list.getByText('Haiglasisene', { exact: true }).count(), 0);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const layout = await page.locator('.lab-order-fields').evaluate(fields => {
      const select = fields.querySelector('#draft-encounter'), box = select.getBoundingClientRect();
      const wrapper = select.closest('.select-wrap'), wrap = wrapper.getBoundingClientRect();
      const note = fields.querySelector('#draft-indication').getBoundingClientRect();
      const arrow = parseFloat(getComputedStyle(wrapper, '::after').top);
      return { arrowOffset: Math.abs(arrow + wrap.top - box.top - box.height / 2),
        noteLast: [...fields.querySelectorAll('input,select')].every(el => el.getBoundingClientRect().bottom <= note.top),
        fullWidth: Math.abs(note.width - fields.clientWidth) <= 2, overflow: fields.scrollWidth - fields.clientWidth };
    });
    assert.ok(layout.arrowOffset <= 2 && layout.noteLast && layout.fullWidth && layout.overflow <= 2, JSON.stringify({ width, ...layout }));
  }
  assert.deepEqual(errors, []);
  console.log('Packaged browser checks passed', { full, prompt, references: first.total, products: products.total });
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    const done = once(server, 'exit');
    server.kill();
    await done;
  }
  await removeTestSite(directory);
}
