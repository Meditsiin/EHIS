// Exercise a shared workstation with fictional records and a separate temporary database.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { withStaffPage } from './browser-ehr-partner-fixture.mjs';

await withStaffPage(async ({ page, url, local, demoPassword }) => {
  const account = userId => ({ userId, password: demoPassword });
  const chart = '.header-patient[data-patient-context="DEMO-2048"]';
  const signedOut = tab => tab.locator('.signin-page').waitFor();
  async function signIn(user, tab = page) {
    await tab.locator('[data-signin-method="password"]').click();
    await tab.locator('.signin-accounts [data-user="' + user + '"]').click();
    await tab.locator('#signin-submit').click();
    await tab.locator('.user-menu').waitFor();
  }
  async function open(tab) {
    if (tab.url() === 'about:blank') await tab.goto(url + '/');
    else await signIn('demo-andres');
    await tab.locator('.workarea-nav [data-care="patients"]').click();
    await tab.locator('#patient-scope').selectOption('all');
    await tab.locator('[data-patient="DEMO-2048"]').first().click();
    await tab.locator(chart).waitFor();
  }
  async function cover(tab) {
    await tab.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    assert.equal(await tab.locator('#app').isVisible(), false);
    assert.equal(await tab.locator('#detail-dialog').isVisible(), false);
  }
  const restore = tab => tab.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  const setHidden = hidden => page.evaluate(hidden => {
    if (hidden) Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    else delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  const chartBounds = () => page.evaluate(() =>
    ['.header-patient .patient-name', '.care-nav', '.summary-panel', '.events-panel'].map(selector => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
      return { selector, x, y, width, height };
    }));
  async function returnToTab() {
    const response = page.waitForResponse('**/api/ehr/workspace');
    await setHidden(false);
    const result = await response;
    assert.equal(result.status(), 200);
    await result.finished();
    return result.request();
  }
  // Detect even a mask that opens and closes between two Playwright assertions.
  async function watchForMask() {
    const watch = await page.evaluateHandle(() => {
      let changes = 0;
      const observer = new MutationObserver(list => { changes += list.length; });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-staff-screen'] });
      return () => { observer.disconnect(); return changes; };
    });
    return async () => {
      assert.equal(await watch.evaluate(stop => stop()), 0, 'Routine checks must not flash the privacy screen');
      await watch.dispose();
    };
  }
  const initialSessions = [];
  const trackSession = req => {
    if (req.method() === 'GET' && req.url().endsWith('/api/ehr/session')) initialSessions.push(req);
  };
  page.on('request', trackSession);
  await open(page);
  page.off('request', trackSession);
  assert.equal(initialSessions.length, 1, 'The early session lookup is consumed once');
  assert.equal(initialSessions[0].headers()['x-ehr-resume'], 'current');
  assert.deepEqual(await page.evaluate(() => performance.getEntriesByType('mark')
    .map(entry => entry.name).filter(name => name.startsWith('ehis-'))),
    ['ehis-session-request', 'ehis-modules-ready', 'ehis-session-ready', 'ehis-workspace-received', 'ehis-screen-ready']);
  assert.doesNotMatch(await page.title(), /Maya|Bennett|2048/);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(history.state)), /Maya|Bennett|2048/);

  const viewport = page.viewportSize();
  const assertNoChartMask = await watchForMask();
  for (const width of [1440, 960, 390]) {
    await page.setViewportSize({ width, height: 720 });
    const nameTop = () => page.locator('.header-patient .patient-name').evaluate(name => name.getBoundingClientRect().top);
    await page.evaluate(() => window.scrollTo(0, 0));
    const initialTop = await nameTop();
    await page.evaluate(() => window.scrollTo(0, 350));
    assert.equal(await page.evaluate(() => window.scrollY), 350);
    assert.equal(await nameTop(), initialTop, 'Patient name stays in place while scrolling');
    const workspace = await page.locator('#workspace').elementHandle();
    const before = await chartBounds();
    await setHidden(true);
    assert.deepEqual(await chartBounds(), before, 'Leaving the tab must not move or resize chart elements');
    const check = await returnToTab();
    assert.ok(check.headers()['x-ehr-workspace-version'], 'Use the server validator for repeat checks');
    await page.locator(chart).waitFor();
    assert.deepEqual(await chartBounds(), before, 'Returning must not move or resize chart elements');
    assert.ok(await workspace.evaluate(node => node.isConnected), 'An access check must not rebuild the workspace');
    assert.equal(await page.evaluate(() => window.scrollY), 350, 'Returning to an authorized chart keeps the reading position');
    assert.equal(await nameTop(), initialTop);
  }
  await page.setViewportSize(viewport);
  console.log('Staff privacy: desktop and phone charts kept their header and reading position across a tab switch.');

  // The chart stays usable even during a slow check superseded by another tab switch.
  await setHidden(true);
  const first = Promise.withResolvers(), resume = Promise.withResolvers();
  await page.route('**/api/ehr/workspace', async route => {
    first.resolve();
    await resume.promise;
    await route.continue();
  }, { times: 1 });
  await setHidden(false);
  await first.promise;
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#staff-screen').count(), 0);
  await page.locator('.patient-name[data-action="patient-details"]').click({ trial: true });
  await setHidden(true);
  resume.resolve();
  await returnToTab();
  await page.locator(chart).waitFor();
  await assertNoChartMask();

  await page.locator('.patient-name[data-action="patient-details"]').click();
  const [download, extract] = await Promise.all([
    page.waitForEvent('download'),
    page.waitForRequest('**/patients/DEMO-2048/extract'),
    page.locator('[data-security-action="export-record"]').click(),
  ]);
  assert.equal(extract.headers()['x-ehis-session'], (await local('/session/status')).sessionId);
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.equal(exported.record.patient.id, 'DEMO-2048');
  assert.equal(exported.session, undefined);
  await download.delete();
  await page.locator('#detail-dialog .close-button').click();

  await page.locator('.user-menu').click();
  await cover(page);
  let release;
  const paused = new Promise(resolve => { release = resolve; });
  await page.route('**/api/ehr/workspace', async route => { await paused; await route.continue(); }, { times: 1 });
  const requested = page.waitForRequest('**/api/ehr/workspace');
  const started = await page.evaluate(() => performance.now());
  await restore(page);
  await requested;
  const mask = page.locator('#staff-screen:modal');
  await mask.locator('p').waitFor();
  assert.ok(await page.evaluate(() => performance.now()) - started >= 250);
  const box = await mask.boundingBox();
  assert.ok(Math.abs(box.y + box.height / 2 - viewport.height / 2) < 2 && box.width < viewport.width);
  assert.equal(await page.locator('#app').isVisible(), false);
  release();
  await page.locator('#detail-dialog .close-button').waitFor();
  await page.locator(chart).waitFor();
  await cover(page);
  await page.route('**/api/ehr/workspace', route => route.abort(), { times: 1 });
  await restore(page);
  await page.locator('#staff-screen button').waitFor();
  assert.equal(await page.locator('#app').isVisible(), false);
  await page.keyboard.press('Escape');
  await page.locator('#staff-screen button').click();
  await page.locator('#detail-dialog .close-button').click();
  await page.locator(chart).waitFor();

  await page.locator('.care-nav [data-care="documentation"]').click();
  await page.locator('[data-action="new-document"]').first().click();
  const editor = page.locator('.rich-text-editor:has(#note-body) .rich-text-surface');
  await editor.fill('Unfinished fictional note. '.repeat(250));
  await editor.evaluate(node => {
    getSelection().collapse(node.firstChild, 11);
    node.scrollTop = 100;
    document.querySelector('#detail-dialog').scrollTop = 60;
  });
  const body = await page.locator('#note-body').inputValue();
  assert.ok(body.includes('Unfinished'));
  const editingState = () => editor.evaluate(node => ({
    history: history.state, length: history.length, url: location.href,
    focused: document.activeElement === node, selectionInEditor: node.contains(getSelection().anchorNode),
    caret: getSelection().anchorOffset, editorScroll: node.scrollTop,
    dialogScroll: document.querySelector('#detail-dialog').scrollTop, scrollY,
  }));
  const draft = await editingState();
  assert.ok(draft.focused && draft.selectionInEditor && draft.editorScroll > 0);
  const assertNoEditorMask = await watchForMask();
  // A chart beside another window remains readable even when the other window has focus.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hasFocus', { value: () => false, configurable: true });
    window.dispatchEvent(new Event('blur'));
  });
  assert.equal(await page.evaluate(() => document.hidden), false);
  assert.equal(await page.locator('#staff-screen').count(), 0, 'Focus loss must not mask a visible chart');
  assert.deepEqual(await editingState(), draft);
  const checks = [];
  const countChecks = request => { if (request.url().endsWith('/api/ehr/workspace')) checks.push(request); };
  page.on('request', countChecks);
  await setHidden(true);
  await returnToTab();
  assert.equal(checks.length, 1, 'A visible chart revalidates even without focus');
  const statusCheck = page.waitForResponse('**/api/ehr/session/status');
  await page.evaluate(() => {
    delete document.hasFocus;
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal((await statusCheck).status(), 200);
  assert.equal(await page.locator('#staff-screen').count(), 0);
  page.off('request', countChecks);
  assert.equal(checks.length, 1, 'Refocusing a visible window must not reload the workspace');
  assert.deepEqual(await editingState(), draft, 'Window switching preserves the active editor');
  assert.equal(await page.locator('#note-body').inputValue(), body);
  await setHidden(true);
  await returnToTab();
  await editor.waitFor();
  await assertNoEditorMask();
  assert.equal(await page.locator('#note-body').inputValue(), body);
  assert.deepEqual(await editingState(), draft, 'A tab switch must leave a half-written note untouched');
  await setHidden(true);
  await page.route('**/api/ehr/workspace', route => route.abort(), { times: 1 });
  await setHidden(false);
  await page.locator('#staff-screen button').waitFor();
  assert.equal(await editor.isVisible(), false, 'A failed background check must hide the draft');
  await page.locator('#staff-screen button').click();
  await editor.waitFor();
  assert.equal(await page.locator('#note-body').inputValue(), body);
  assert.deepEqual(await editingState(), draft, 'Retry must resume the same editor without navigating');
  await page.keyboard.type('X');
  assert.ok((await page.locator('#note-body').inputValue()).startsWith('Unfinished X'), 'Typing continues at the saved caret');
  console.log('Staff privacy: unsaved note, caret, scroll and history survived a tab switch and retry.');

  // A second tab can be open at the same time. Neither may show the former workspace after logout.
  const second = await page.context().newPage();
  await open(second);
  await page.evaluate(() => sessionStorage.setItem('ehr.noteDraft.training', 'fictional'));
  await second.locator('.user-menu').click();
  await second.locator('[data-action="sign-out"]').click();
  await Promise.all([signedOut(page), signedOut(second)]);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('ehr.noteDraft.training')), null);
  await page.goBack();
  await signedOut(page);
  assert.equal(await page.locator(chart).count(), 0);
  assert.equal((await local('/session/status')).authenticated, false);
  console.log('Staff privacy: masked restoration, offline retry, cross-tab logout and browser history passed.');

  await open(page);
  await signIn('demo-jaana', second);
  await signedOut(page);
  assert.equal(await page.locator(chart).count(), 0);
  assert.equal((await local('/session/status')).userId, 'demo-jaana');
  await second.close();
  console.log('Staff privacy: a different sign-in in another tab cleared the old chart.');

  await open(page);
  await cover(page);
  await local('/session', account('demo-jaana'));
  await restore(page);
  await signedOut(page);
  assert.equal(await page.locator('.header-patient').count(), 0);
  assert.equal((await local('/session/status')).userId, 'demo-jaana');
  console.log('Staff privacy: a restored tab cannot adopt a changed sign-in.');

  await open(page);
  await page.route('**/api/ehr/session/end', route => route.abort(), { times: 2 });
  await page.locator('.user-menu').click();
  await page.locator('[data-action="sign-out"]').click();
  await page.locator('#staff-screen button').waitFor();
  await page.reload();
  await page.locator('#staff-screen button').waitFor();
  assert.equal(await page.locator('#app').isVisible(), false);
  await page.locator('#staff-screen button').click();
  await signedOut(page);
  assert.equal((await local('/session/status')).authenticated, false);
  console.log('Staff privacy: failed sign-out stays covered until a successful retry.');

  // An administrator moves a nurse to another department while her tab is inactive.
  await signIn('demo-piret');
  await page.locator('.workarea-nav [data-care="patients"]').click();
  await page.locator('#patient-scope').selectOption('all');
  await page.locator('[data-patient="DEMO-2048"]').first().click();
  await page.locator(chart).waitFor();
  await page.locator('.user-menu').click();
  await setHidden(true);
  const admin = await page.context().browser().newContext();
  try {
    const headers = { 'X-Demo-Role': 'clinician' };
    const login = await admin.request.post(url + '/api/ehr/session', { headers, data: account('demo-andres') });
    assert.equal(login.status(), 200);
    const move = await admin.request.put(url + '/api/ehr/admin/users/demo-piret', {
      headers, data: { role: 'nurse', admin: false, headOf: null, wardId: '3a' },
    });
    assert.equal(move.status(), 200, (await move.json()).error);
    const loaded = page.waitForEvent('load');
    await setHidden(false);
    await loaded;
    await page.locator('.user-menu').waitFor();
    assert.equal(await page.locator(chart).count(), 0);
    assert.equal(await page.locator('#detail-dialog[open]').count(), 0);
    const patient = (await local('/workspace')).records.find(row => row.patient.id === 'DEMO-2048');
    assert.equal(patient.restricted, true);
    await page.locator('.user-menu').click();
    await page.locator('[data-action="sign-out"]').click();
    await signedOut(page);
  } finally { await admin.close(); }
  console.log('Staff privacy: a change of department withdrew access before restoration.');

  await local('/session', account('demo-andres'));
  const config = await page.request.put(url + '/api/ehr/admin/users/demo-jaana', {
    headers: { 'X-Demo-Role': 'clinician' },
    data: { roles: ['nurse'], admin: false, headOf: null, idleMinutes: 1 },
  });
  assert.equal(config.status(), 200, (await config.json()).error);
  await signIn('demo-jaana');
  const status = await local('/session/status');
  assert.ok(status.expiresAt - status.serverNow <= 60000);
  await page.locator('.signin-page').waitFor({ timeout: 85000 });
  assert.equal((await local('/session/status')).authenticated, false);
  console.log('Staff privacy: real one-minute idle limit signed out despite automatic polling.');
});
