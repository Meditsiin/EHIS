// Exercise the real background timer without waiting 30 seconds between updates.
import assert from 'node:assert/strict';
import path from 'node:path';
import { patientRecords } from '../ehr/model.js';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

await withEhrBrowser(async ({ browser, url, directory }) => {
  const db = new PostgresDatabase(path.join(directory, 'ehr'));
  try {
    const source = patientRecords.find(record => record.patient.id === 'DEMO-2048').notes[0];
    const insert = db.prepare('INSERT INTO notes(id,data) VALUES (?,?)');
    for (let i = 0; i < 32; i++) {
      const id = 'DEMO-REFRESH-' + i;
      insert.run(id, JSON.stringify({ ...source, id, patientId: 'DEMO-2048', body: 'Fictional entry ' + i }));
    }
  } finally { db.close(); }
  const page = await browser.newPage({ locale: 'et-EE', viewport: { width: 1280, height: 640 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const interval = window.setInterval;
    window.setInterval = (callback, delay, ...args) => {
      if (callback.name === 'poll' && delay === 30000) { window.refreshWorkspace = callback; return 0; }
      return interval(callback, delay, ...args);
    };
  });
  await page.goto(url);
  await page.locator('.signin-accounts [data-user="demo-jaana"]').click();
  await page.locator('#signin-submit').click();
  // A worklist refresh can also finish after the reader has left the list.
  await page.locator('.workarea-nav [data-care="consultants"]').click();
  const delayed = Promise.withResolvers(), requested = Promise.withResolvers();
  await page.route('**/api/ehr/workspace', async route => {
    const response = await route.fetch();
    requested.resolve();
    await delayed.promise;
    await route.fulfill({ response });
  }, { times: 1 });
  await page.locator('[data-action="refresh-worklist"]').click();
  await requested.promise;
  await page.locator('.workarea-nav [data-care="patients"]').click();
  const list = await page.locator('#workspace').elementHandle();
  const received = page.waitForResponse('**/api/ehr/workspace');
  delayed.resolve();
  await (await received).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.ok(await list.evaluate(node => node.isConnected), 'A late worklist response leaves the patient list alone');
  await clickChartControl(page.locator('[data-patient-scope="all"]'));
  await page.locator('[data-patient="DEMO-2048"]').first().click();
  const tab = name => page.locator(`.care-nav [data-care="${name}"]`).click();
  await tab('nursing-care');
  await page.locator('[data-nu-tab="fluids"]').click();
  const hourly = page.locator('.nu-details:has(.nu-hourly)');
  await hourly.locator('summary').click();
  // Model a long chart on each poll. The omitted lab history must come from
  // the real section endpoint before the workspace can be displayed again.
  let shortList = false;
  await page.route('**/api/ehr/workspace*', async route => {
    const headers = { ...route.request().headers() };
    delete headers['x-ehr-workspace-version'];
    const response = await route.fetch({ headers });
    const data = await response.json();
    const chart = data.records.find(record => record.patient.id === 'DEMO-2048');
    chart.deferredHistory = { ...chart.deferredHistory, labs: 45 };
    chart.observations = [];
    if (shortList) {
      chart.notes = chart.notes.slice(0, 20);
      delete chart.deferredHistory.notes;
    }
    data.workspaceTag += '-' + Date.now();
    await route.fulfill({ response, json: data });
  });
  async function checkRefresh(view) {
    const result = await page.evaluate(async () => {
      window.scrollTo(0, 360);
      const before = window.scrollY, original = document.querySelector('#workspace');
      let loading = false;
      const observer = new MutationObserver(() => {
        if (document.querySelector('[data-history-loading]')) loading = true;
      });
      observer.observe(document.querySelector('#app'), { subtree: true, childList: true });
      await window.refreshWorkspace();
      observer.disconnect();
      return { before, after: window.scrollY, loading, updated: !original.isConnected };
    });
    console.log(view, result);
    assert.ok(result.before >= 200 && result.updated, 'The fixture scrolled and a changed workspace was applied');
    assert.equal(result.loading, false, 'A background refresh must not replace the current page with a loading message');
    assert.equal(result.after, result.before, 'The reading position survives the refresh');
  }
  await checkRefresh('Nursing care');
  assert.ok(await hourly.evaluate(node => node.open));
  await tab('lab');
  await page.locator('.lab-table').waitFor();
  await checkRefresh('Lab results');
  // Changing views during a slow refresh must also cancel position restoration.
  const gate = Promise.withResolvers(), chartUrl = '**/patients/DEMO-2048/chart';
  await page.route(chartUrl, async route => {
    await gate.promise;
    await route.continue();
  }, { times: 1 });
  const started = page.waitForRequest(chartUrl);
  const polling = page.evaluate(() => window.refreshWorkspace());
  await started;
  await tab('chart');
  await page.locator('.summary-panel').waitFor();
  const current = await page.locator('#workspace').elementHandle();
  gate.resolve();
  await polling;
  assert.ok(await current.evaluate(node => node.isConnected), 'A late response leaves the new view alone');
  await clickChartControl(page.locator('.encounter-overview'));
  await page.locator('.encounter-overview[aria-pressed="true"]').waitFor({ state: 'attached' });
  const loadHistory = page.locator('[data-action="load-history"]');
  if (await loadHistory.count()) {
    await loadHistory.click();
    await loadHistory.waitFor({ state: 'detached' });
  }
  await checkRefresh('Full timeline');
  assert.equal(await loadHistory.count(), 0, 'A full timeline stays expanded');
  await tab('documentation');
  await page.locator('.document-entry').nth(24).waitFor();
  await page.locator('[data-action="older-documents"]:enabled').click();
  await page.locator('.document-entry').nth(25).waitFor();
  const count = await page.locator('.document-entry').count();
  await checkRefresh('Documentation');
  assert.equal(await page.locator('.document-entry').count(), count, 'Older pages stay open');
  shortList = true;
  await checkRefresh('Short document list');
  assert.equal(await page.locator('[data-action="older-documents"]').count(), 0);
  shortList = false;
  await checkRefresh('Newly paged document list');
  assert.equal(await page.locator('.document-entry').count(), 25);
  await tab('chart');
  await clickChartControl(page.locator('[data-encounter="current"]'));
  await page.locator('[data-encounter="current"][aria-pressed="true"]').waitFor({ state: 'attached' });
  await tab('nursing-care');
  await page.locator('[data-nu-tab="fluids"]').click();
  await page.locator('[data-nu-fluid]').first().click();
  const input = page.locator('#nu-volume');
  await input.fill('120');
  await page.evaluate(() => window.refreshWorkspace());
  assert.equal(await input.inputValue(), '120');
  assert.deepEqual(errors, []);
});
