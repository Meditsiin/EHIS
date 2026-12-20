// Real cross-document history in Edge, with the portal's normal service worker.
import assert from 'node:assert/strict';
import { patientRecords } from '../ehr/model.js';
import { withStaffPage } from './browser-ehr-partner-fixture.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

// Installed before application code. Retain only counters across any follow-up
// reload the app performs. Animation callbacks cannot observe browser UI pixels.
function observeDocument() {
  if (window !== top) return;
  const markers = location.pathname === '/portal/'
    ? '.portal-workspace, .portal-print-header, .portal-user'
    : '.header-patient, .user-menu, #detail-dialog[open]';
  const visible = () => [...document.querySelectorAll(markers)].some(node =>
    node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
  const start = () => window.restoreEvidence = {
    persisted: null, visibleAtShow: null, samples: 0, visibleSamples: 0,
  };
  let report = start(), frame;
  function sample() {
    if (!document.hidden) {
      report.samples++;
      if (visible()) report.visibleSamples++;
    }
    frame = requestAnimationFrame(sample);
  }
  frame = requestAnimationFrame(sample);
  addEventListener('pageshow', event => {
    if (!event.isTrusted) return;
    if (event.persisted) {
      report = start();
      frame = requestAnimationFrame(sample);
    }
    report.persisted = event.persisted;
    report.visibleAtShow = visible();
    const navigation = performance.getEntriesByType('navigation')[0];
    report.navigation = navigation?.type;
    if (!event.persisted) report.reasons = navigation?.notRestoredReasons?.reasons?.map(item => item.reason);
  }, true);
  // Register after the application modules so we observe their completed handlers.
  addEventListener('DOMContentLoaded', () => addEventListener('pagehide', () => {
    cancelAnimationFrame(frame);
    sessionStorage.setItem('test.left', JSON.stringify({ path: location.pathname, visible: visible() }));
    if (location.pathname !== sessionStorage.getItem('test.target')) return;
    const prior = JSON.parse(sessionStorage.getItem('test.history') || '[]');
    sessionStorage.setItem('test.history', JSON.stringify([...prior, report]));
  }));
}

await withStaffPage(async ({ page, url }) => {
  const context = page.context();
  console.log('Headless Microsoft Edge ' + context.browser().version());
  await context.addInitScript(observeDocument);
  const forward = await context.newPage();
  const logout = await context.newPage();
  const errors = [];
  for (const tab of [forward, logout]) tab.on('pageerror', () => errors.push('Page script error'));

  for (const portal of [false, true]) {
    const surface = portal ? 'portal' : 'staff';
    const target = url + (portal ? '/portal/' : '/');
    const away = url + (portal ? '/' : '/portal/');
    const signedIn = portal ? '#portal-health-search' : '.user-menu';
    const signedOut = portal ? '#portal-sign-in' : '.signin-page';
    const otherSignIn = portal ? '.signin-page' : '#portal-sign-in';
    const workerControls = () => navigator.serviceWorker?.controller?.state === 'activated'
      && new URL(navigator.serviceWorker.controller.scriptURL).pathname === '/portal/sw.js';

    await page.goto(target);
    if (portal) {
      await page.waitForFunction(workerControls);
      assert.ok((await page.reload()).fromServiceWorker(), 'Portal navigation must use its service worker');
      await page.locator('[data-signin-method="smart-id"]').click();
      await page.locator('#portal-code').fill(patientRecords[0].patient.personalCode);
      await page.locator('#portal-signin-submit').click();
      await page.locator('[data-phone-confirm]').click();
      await page.locator('nav [data-tab="health"]').click();
      await page.locator(signedIn).waitFor();
    } else {
      await page.locator('.workarea-nav [data-care="patients"]').click();
      await clickChartControl(page.locator('[data-patient-scope="all"]'));
      await page.locator('[data-patient="DEMO-2048"]').first().click();
      await page.locator('.header-patient[data-patient-context="DEMO-2048"]').waitFor();
    }
    await page.goto(away);
    await page.locator(otherSignIn).waitFor();

    // Prepare a second independent history stack for Forward. First demonstrate
    // the same traversal while still authorized, including a positive visibility check.
    await forward.goto(away);
    await forward.locator(otherSignIn).waitFor();
    await forward.goto(target + (portal ? '#health' : ''));
    await forward.locator(signedIn).waitFor();
    await forward.goBack({ waitUntil: 'commit' });
    await forward.locator(otherSignIn).waitFor();
    async function traverse(tab, direction, authorized) {
      const left = await tab.evaluate(path => {
        sessionStorage.setItem('test.target', path);
        sessionStorage.removeItem('test.history');
        return JSON.parse(sessionStorage.getItem('test.left'));
      }, new URL(target).pathname);
      assert.equal(left?.path, new URL(target).pathname);
      assert.equal(left.visible, false, 'Workspace visible at pagehide');
      await tab[direction]({ waitUntil: 'commit' });
      await tab.locator(authorized ? signedIn : signedOut).waitFor();
      await tab.waitForFunction(() => window.restoreEvidence?.persisted != null && window.restoreEvidence.samples >= 2);
      await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const reports = await tab.evaluate(() =>
        [...JSON.parse(sessionStorage.getItem('test.history') || '[]'), window.restoreEvidence]);
      const first = reports[0];
      first.visibleAtHide = left.visible;
      const result = first.persisted ? 'back/forward cache' : 'new document';
      const worker = await tab.evaluate(workerControls);
      console.log(JSON.stringify({ surface, direction, authorized, result, worker, reports }));
      assert.equal(worker, portal);
      assert.notEqual(first.persisted, null, 'Expected a native pageshow event');
      if (first.persisted) assert.equal(first.visibleAtShow, false, 'Workspace visible at cached pageshow');
      else {
        assert.equal(first.navigation, 'back_forward');
        console.log('Back/forward cache evidence pending for this traversal. Edge loaded a new document.');
      }
      if (authorized) assert.ok(reports.some(item => item.visibleSamples > 0));
      else for (const item of reports) {
        assert.equal(item.visibleAtShow, false);
        assert.equal(item.visibleSamples, 0, 'Workspace visible during signed-out history navigation');
      }
    }
    await traverse(forward, 'goForward', true);
    await forward.goBack({ waitUntil: 'commit' });
    await forward.locator(otherSignIn).waitFor();

    // The target documents are both away when another tab ends the session.
    await logout.goto(target);
    const ended = logout.waitForResponse('**/api/ehr/' + (portal ? 'portal/logout' : 'session/end'));
    await logout.locator('[data-action="sign-out"]:visible').first().click();
    assert.equal((await ended).status(), 200);
    await logout.locator(signedOut).waitFor();
    await traverse(page, 'goBack', false);
    await traverse(forward, 'goForward', false);
  }
  assert.deepEqual(errors, []);
}, { nativeHistory: true });
