// Preparation-guide review, reversible navigation and aligned order controls in an isolated demo.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';
import { recordText } from '../ehr/i18n.js';
import { clickChartControl } from './browser-ehr-controls.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-preparation-guides-'));
const screenshots = path.join(root, '.local-preview', 'preparation-guides');
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: root,
  env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let output = '', browser, activePage;
const errors = [], patientId = 'DEMO-2048', privateMarker = 'GENERAL-OUTBOX-NOT-FOR-ORDER-GUIDES';
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Guide test server startup timed out')), 15000);
    server.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } });
    server.once('error', error => { clearTimeout(timer); reject(error); });
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true, timeout: 30000 });
  await mkdir(screenshots, { recursive: true });
  async function person(userId, language = 'en', width = 1440) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: width < 600 ? 844 : 1000 } });
    await context.addInitScript(language => localStorage.setItem('ehis.language', language), language);
    const page = await context.newPage(); page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(30000);
    page.on('pageerror', error => { errors.push(error.stack || error.message); console.error(error.stack || error.message); });
    const call = async (route, data, method = data === undefined ? 'GET' : 'POST') => {
      const response = await page.request.fetch(url + '/api/ehr/' + route, { method, headers: { 'X-Demo-Role': 'clinician' }, ...(data === undefined ? {} : { data }) });
      const body = await response.json(); assert.equal(response.status(), 200, route + ': ' + JSON.stringify(body)); return body;
    };
    await call('session', { userId, password: demoPassword });
    return { page, call };
  }
  async function close(page) { if (await page.locator('#detail-dialog[open]').count()) await page.locator('#detail-dialog .close-button').click(); }
  async function chart(page) {
    activePage = page; await page.goto(url + '/', { waitUntil: 'domcontentloaded' }); await page.locator('.user-menu').waitFor();
    const patients = page.locator('.workarea-nav [data-care="patients"]');
    if (!await patients.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await patients.click(); await clickChartControl(page.locator('[data-patient-scope="all"]')); await page.locator('#patient-search').fill('Maya Bennett');
    await page.locator(`.panel:has(.patient-list-toolbar) [data-patient="${patientId}"]`).first().click();
    await page.locator('.care-nav [data-care="chart"]').click();
  }
  async function openOrder(page, orderId) {
    await close(page); await clickChartControl(page.locator('[data-orders="list"]').first());
    await page.locator(`[data-order-detail="service|${orderId}"]`).click();
    await page.locator(`[data-order-guide="service|${orderId}"]`).waitFor();
  }
  async function sameOrder(page, orderId) {
    assert.equal(await page.locator('#order-guide-form').count(), 0, 'Guide navigation returns to the order detail');
    assert.equal(await page.locator(`[data-order-guide="service|${orderId}"]`).isVisible(), true);
    assert.equal(await page.locator('#order-comment-form').getAttribute('data-id'), orderId);
  }
  async function saveUi(page, selector, routeEnd) {
    const pending = page.waitForResponse(response => response.url().endsWith(routeEnd) && response.request().method() === 'POST');
    await page.locator(selector).click(); const response = await pending;
    assert.equal(response.status(), 200, await response.text()); return response.json();
  }
  async function setGuideText(page, text) {
    const textarea = page.locator('#order-guide-text');
    if (await textarea.isVisible()) await textarea.fill(text);
    else await textarea.locator('xpath=ancestor::div[contains(@class,"rich-text-editor")]').locator('.rich-text-surface').fill(text);
  }
  async function aligned(page, inputSelector, buttonSelector, label) {
    const control = page.locator(inputSelector), button = page.locator(buttonSelector);
    await control.evaluate(element => element.scrollIntoView({ block: 'center' }));
    const input = await control.boundingBox(), action = await button.boundingBox();
    const header = await page.locator('#detail-dialog .dialog-header').boundingBox(), footer = await page.locator('#detail-dialog .dialog-footer').boundingBox();
    assert.ok(input.y >= header.y + header.height - 1 && action.y >= header.y + header.height - 1 && input.y + input.height <= footer.y + 1 && action.y + action.height <= footer.y + 1, `${label} input and button are exposed between the sticky header and footer`);
    assert.ok(Math.abs(input.y + input.height - action.y - action.height) <= 2, `${label} aligns with its input`);
    assert.ok(action.y < input.y + input.height && action.y + action.height > input.y, `${label} stays beside its input`);
    const lines = await button.evaluate(element => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT), tops = new Set();
      while (walker.nextNode()) if (walker.currentNode.textContent.trim()) { const range = document.createRange(); range.selectNodeContents(walker.currentNode); for (const rect of range.getClientRects()) if (rect.width) tops.add(Math.round(rect.top)); }
      return { count: tops.size, fits: element.scrollWidth <= element.clientWidth + 1 };
    });
    assert.equal(lines.count, 1, `${label} text stays on one line`); assert.equal(lines.fits, true, `${label} text is not clipped`);
  }
  async function snapshot(page, name) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + ' page fits');
    assert.ok(await page.locator('#detail-dialog').evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1), name + ' dialog fits');
    await page.screenshot({ path: path.join(screenshots, name + '.png'), animations: 'disabled' });
  }

  const admin = await person('demo-andres');
  let data = await admin.call('order-instructions/send', { patientId, label: 'Private generic notice', instructions: privateMarker });
  const service = data.orderConfig.services.find(item => item.label === 'Gastroscopy');
  assert.ok(service);
  const templateIds = ['forms-home-head-injury', 'forms-home-wound-care'];
  const templates = templateIds.map(id => data.orderConfig.forms.find(item => item.id === id));
  assert.ok(templates.every(Boolean));
  await admin.page.context().close();

  for (const language of ['en', 'et']) for (const width of [1440, 390]) {
    const { page, call } = await person('demo-rasmus', language, width);
    data = await call('service-orders', { patientId, encounterId: 'current', serviceId: service.id, priority: 'Routine', plannedAt: null, fields: { 'Anticoagulant or antiplatelet medicine in use': false } });
    const order = data.serviceOrders.at(-1), key = `service|${order.id}`;
    assert.equal('outbox' in data, false, 'A non-administrator does not receive the general notification outbox');
    assert.ok(!JSON.stringify(data.orderGuides || []).includes(privateMarker));
    await chart(page); await openOrder(page, order.id);
    assert.equal(await page.locator(`[data-service-action="accept"][data-service-id="${order.id}"]`).isVisible(), true, 'An unaccepted gastroscopy offers its real next step');
    const longest = data.orderConfig.services.toSorted((a, b) => b.label.length - a.label.length)[0];
    await page.locator('#service-add').selectOption(longest.id);
    await aligned(page, '#service-add', '[data-service-action="add"]', 'Add to order');
    await snapshot(page, `${language}-${width}-add-service`);
    await aligned(page, '#order-comment', '#order-comment-form button[type="submit"]', 'Add comment');
    await snapshot(page, `${language}-${width}-comment`);
    await page.locator('#order-comment').fill(`QA comment ${language} ${width}`);
    await saveUi(page, '#order-comment-form button[type="submit"]', '/api/ehr/order-comments');
    await sameOrder(page, order.id);
    const before = (await call('workspace')).orderGuides || [];

    await page.locator(`[data-order-guide="${key}"]`).click();
    for (const template of templates) {
      await page.locator('#order-guide-template').selectOption(template.id);
      const preview = await page.locator('#order-guide-text').inputValue();
      for (const part of template.text.split(';').map(part => part.trim()).filter(Boolean)) {
        const source = part.replaceAll('{patient}', 'Maya Bennett'), localized = recordText(part, language).replaceAll('{patient}', 'Maya Bennett');
        assert.ok(preview.includes(source) || preview.includes(localized), 'Every personalized template paragraph is available before save: ' + source);
      }
      assert.ok(!preview.includes('{patient}'));
    }
    await snapshot(page, `${language}-${width}-template-preview`);
    await page.locator('.dialog-footer [data-action="close-dialog"]').click();
    // A changed guide warns once; cancelling again discards it.
    if (await page.locator('#order-guide-form').count()) await page.locator('.dialog-footer [data-action="close-dialog"]').click();
    await sameOrder(page, order.id);
    assert.equal((await call('workspace')).orderGuides.length, before.length, 'Cancel returns to the same order without creating a guide');

    await page.locator(`[data-order-guide="${key}"]`).click();
    await page.locator('#order-guide-template').selectOption(templates[1].id);
    const instructions = `QA reviewed instructions for Maya Bennett (${language} ${width}).\nThis order keeps the reviewed text override.`;
    await setGuideText(page, instructions);
    data = await saveUi(page, 'button[form="order-guide-form"]', '/api/ehr/order-instructions/send');
    const guide = data.orderGuides.find(item => item.orderId === order.id && item.instructions === instructions && !item.removedAt);
    assert.ok(guide, 'Reviewed text is stored against the exact order');
    assert.equal(guide.templateId, templates[1].id); assert.equal(guide.version, 1);
    assert.equal('outbox' in data, false); await sameOrder(page, order.id);
    assert.ok((await page.locator(`[data-order-guide-id="${guide.id}"]`).innerText()).includes(instructions.split('\n')[0]));

    await chart(page); await openOrder(page, order.id);
    await page.locator(`[data-order-guide-edit="${guide.id}"]`).click();
    assert.equal(await page.locator('#order-guide-text').inputValue(), instructions, 'Edit loads the saved override, not the original template');
    let reviewed = instructions, reviewedVersion = guide.version;
    if (language === 'en' && width === 1440) {
      const unsaved = instructions + '\nUnsaved local review must survive a stale version.';
      await setGuideText(page, unsaved);
      reviewed += '\nA colleague saved this current revision.';
      data = await call(`order-instructions/${guide.id}/update`, { patientId, expectedVersion: guide.version, instructions: reviewed });
      reviewedVersion = data.orderGuides.find(item => item.id === guide.id).version;
      const cancel = page.locator('.dialog-footer [data-action="close-dialog"]');
      let lockedDuringRefresh;
      await page.route('**/api/ehr/workspace', async route => {
        lockedDuringRefresh = await cancel.isDisabled();
        await route.continue();
      }, { times: 1 });
      const stale = page.waitForResponse(response => response.url().endsWith(`/api/ehr/order-instructions/${guide.id}/update`) && response.request().method() === 'POST');
      await page.locator('button[form="order-guide-form"]').click();
      assert.equal((await stale).status(), 409);
      await page.locator('#dialog-error:not([hidden])').waitFor();
      assert.equal(await page.locator('#order-guide-text').inputValue(), unsaved, 'A stale save keeps the clinician\'s unsaved review text');
      assert.equal(lockedDuringRefresh, true, 'Cancel must wait for the latest revision');
      await cancel.click();
      if (await page.locator('#order-guide-form').count()) await cancel.click();
      await sameOrder(page, order.id);
      assert.ok((await page.locator(`[data-order-guide-id="${guide.id}"]`).innerText()).includes(reviewed.split('\n').at(-1)), 'Cancel reveals the refreshed current guide');
      await page.locator(`[data-order-guide-edit="${guide.id}"]`).click();
      assert.equal(await page.locator('#order-guide-text').inputValue(), reviewed, 'Reopening requires review of the current text after a conflict');
      assert.equal(await page.locator('#order-guide-form').getAttribute('data-version'), String(reviewedVersion));
    }
    const edited = reviewed + '\nReviewed again before the visit.';
    await setGuideText(page, edited);
    data = await saveUi(page, 'button[form="order-guide-form"]', `/api/ehr/order-instructions/${guide.id}/update`);
    const updated = data.orderGuides.find(item => item.id === guide.id);
    assert.equal(updated.instructions, edited); assert.equal(updated.version, reviewedVersion + 1);
    await sameOrder(page, order.id); await snapshot(page, `${language}-${width}-edited-guide`);
    await page.locator(`[data-order-guide-remove="${guide.id}"]`).click();
    await page.locator('[data-action="dialog-back"]').click();
    await sameOrder(page, order.id);
    assert.equal(await page.locator(`[data-order-guide-id="${guide.id}"]`).isVisible(), true, 'Cancel removal keeps the attached guide');
    await page.locator(`[data-order-guide-remove="${guide.id}"]`).click();
    if (language === 'en' && width === 1440) {
      assert.equal(await page.locator('[data-order-guide-remove-confirm]').getAttribute('data-order-guide-version'), String(updated.version));
      const currentText = edited + '\nChanged by a colleague before removal.';
      data = await call(`order-instructions/${guide.id}/update`, { patientId, expectedVersion: updated.version, instructions: currentText });
      const currentVersion = data.orderGuides.find(item => item.id === guide.id).version;
      for (let attempt = 0; attempt < 2; attempt++) {
        const stale = page.waitForResponse(response => response.url().endsWith(`/api/ehr/order-instructions/${guide.id}/remove`) && response.request().method() === 'POST');
        await page.locator(`[data-order-guide-remove-confirm="${guide.id}"]`).click();
        assert.equal((await stale).status(), 409);
        await page.locator('#dialog-error:not([hidden])').waitFor();
        assert.equal(await page.locator('.order-guide-text').innerText(), edited, 'A stale removal keeps the exact text that was confirmed');
        assert.equal(await page.locator('[data-order-guide-remove-confirm]').getAttribute('data-order-guide-version'), String(updated.version), 'Retrying cannot silently confirm the newer revision');
        const current = (await call('workspace')).orderGuides.find(item => item.id === guide.id);
        assert.equal(current.version, currentVersion); assert.ok(!current.removedAt, 'A repeated stale confirmation cannot remove the newer guide');
      }
      await page.locator('[data-action="dialog-back"]').click();
      await sameOrder(page, order.id);
      assert.ok((await page.locator(`[data-order-guide-id="${guide.id}"]`).innerText()).includes(currentText.split('\n').at(-1)));
      await page.locator(`[data-order-guide-remove="${guide.id}"]`).click();
      assert.equal(await page.locator('.order-guide-text').innerText(), currentText);
      assert.equal(await page.locator('[data-order-guide-remove-confirm]').getAttribute('data-order-guide-version'), String(currentVersion));
    }
    data = await saveUi(page, `[data-order-guide-remove-confirm="${guide.id}"]`, `/api/ehr/order-instructions/${guide.id}/remove`);
    const removed = data.orderGuides.find(item => item.id === guide.id);
    assert.ok(removed.removedAt); assert.equal(removed.status, 'Cancelled');
    await sameOrder(page, order.id);
    assert.equal(await page.locator(`[data-order-guide-id="${guide.id}"]`).count(), 0, 'Removed guide leaves the active order display');
    assert.equal('outbox' in data, false); assert.ok(!(await page.locator('#detail-dialog').innerText()).includes(privateMarker));
    await page.context().close();
    console.log(`PASS preparation guides, source navigation and aligned controls ${language} ${width}`);
  }
  assert.deepEqual(errors, []);
  console.log('PASS full guide preview, cancel/back, reviewed override, edit/removal, stale edit/removal recovery, non-admin outbox privacy and EN/ET desktop/mobile button alignment.');
} catch (error) {
  if (activePage && !activePage.isClosed()) await activePage.screenshot({ path: path.join(screenshots, 'failure.png'), timeout: 10000 }).catch(() => {});
  throw error;
} finally {
  for (const context of browser?.contexts() || []) await context.close();
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) { const exited = once(server, 'exit'), force = setTimeout(() => server.kill('SIGKILL'), 5000); server.kill(); await exited; clearTimeout(force); }
  assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith('ehr-preparation-guides-'));
  await removeTestSite(directory);
}
