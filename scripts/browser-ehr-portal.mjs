// Patient-facing workflows in Edge against a disposable database, including both languages and phone layouts.
import { openAdminView, clickChartControl } from './browser-ehr-controls.mjs';
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { json as readJson } from 'node:stream/consumers';
import { mkdir, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { patientRecords } from '../ehr/model.js';
import { demoPassword } from '../server/ehr-security.mjs';

const repository = fileURLToPath(new URL('../', import.meta.url));
const directory = await createTestSite(path.join(tmpdir(), 'ehr-portal-browser-'));
assert.equal(path.dirname(directory), path.resolve(tmpdir()));
const screenshots = path.join(repository, '.local-preview', 'portal');
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  cwd: repository,
  env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr') },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '', browser;
const errors = [];
server.stderr.on('data', chunk => { output += chunk; });
const code = id => patientRecords.find(record => record.patient.id === id).patient.personalCode;

try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Portal test server did not start')), 120000);
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', status => { clearTimeout(timer); reject(new Error('Portal test server exited ' + status + ': ' + output)); });
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  await mkdir(screenshots, { recursive: true });
  const staff = await browser.newContext();
  async function staffCall(route, data, method = 'POST') {
    const response = await staff.request.fetch(url + '/api/ehr' + route, { method, headers: { 'X-Demo-Role': 'clinician' }, ...(data === undefined ? {} : { data }) });
    const body = await response.json();
    assert.equal(response.status(), 200, route + ': ' + JSON.stringify(body));
    return body;
  }
  await staffCall('/session', { userId: 'demo-andres', password: demoPassword });
  const setClock = async now => {
    const clock = await staffCall('/clock', undefined, 'GET');
    await staffCall('/admin/clock', { mode: 'fixed', now, expectedVersion: clock.version }, 'PUT');
  };
  await setClock('2026-12-04T10:30');
  await staffCall('/patients/DEMO-2062/access', { reason: { kind: 'treatment' } });
  await staffCall('/patients/DEMO-2062/disclosure', { action: 'released', basis: 'Police request', recipient: 'Demo investigator', scope: [], decision: 'Internal decision note' });
  // A final reviewed stool assay must survive the transition from laboratory to patient.
  const source = 'DEMO-2062', assayOrder = await staffCall('/orders', { patientId: source, testIds: ['cdiff'], timing: 'now', priority: 'urgent' });
  const resultId = 'order:' + source + ':' + assayOrder.orders.filter(row => row.patientId === source).at(-1).id;
  await staffCall('/staff', { id: resultId, patientId: source, role: 'laboratory', status: 'Collected' });
  const laboratory = await browser.newContext();
  try {
    const post = async (path, data) => {
      const response = await laboratory.request.post(url + '/api/ehr' + path, { data, headers: { 'X-Demo-Role': 'laboratory' } });
      assert.equal(response.status(), 200, await response.text());
    };
    await post('/session', { userId: 'demo-anneli', password: demoPassword });
    await post('/staff', { id: resultId, patientId: source, role: 'laboratory', status: 'Specimen received' });
    await post('/lab-results/' + encodeURIComponent(resultId) + '/release', { patientId: source, expectedVersion: 0,
      micro: { material: 'Stool', cdiff: { toxin: 'Negative', pcr: 'Negative' } } });
  } finally { await laboratory.close(); }
  await staffCall('/acknowledgements', { sourceType: 'lab', sourceId: resultId, expectedVersion: 1 });
  await staffCall('/questionnaires', { patientId: 'DEMO-2062', questionnaireId: 'wellbeing' });
  await staffCall('/portal-messages', { patientId: 'DEMO-2062', text: 'Please bring your home measurements to the appointment.' });

  const context = await browser.newContext({ hasTouch: true, locale: 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(() => { if (location.protocol === 'http:' && !localStorage.getItem('ehis.language')) localStorage.setItem('ehis.language', 'en'); });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  const authRequests = [];
  page.on('request', request => {
    if (request.method() === 'POST' && /\/api\/ehr\/portal\/session(?:\/[^/?]+)?$/.test(request.url())) authRequests.push({ url: request.url(), data: request.postDataJSON() });
  });
  const fits = async label => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    if (overflow) await page.screenshot({ path: path.join(screenshots, 'overflow.png'), fullPage: true });
    assert.equal(overflow, false, label + ' has no page overflow');
  };
  const tab = async id => {
    await page.locator(`nav [data-tab="${id}"]`).click();
    await page.waitForFunction(value => document.querySelector(`nav [data-tab="${value}"]`)?.getAttribute('aria-pressed') === 'true' || document.querySelector(`nav [data-tab="${value}"]`)?.getAttribute('aria-current') === 'page', id);
    await page.waitForFunction(value => {
      const active = document.querySelector(`nav [data-tab="${value}"]`), strip = active.closest('nav').getBoundingClientRect(), button = active.getBoundingClientRect();
      return button.left >= strip.left - 1 && button.right <= strip.right + 1;
    }, id);
  };
  const me = async () => {
    const response = await page.request.get(url + '/api/ehr/portal/me');
    assert.equal(response.status(), 200);
    return response.json();
  };
  async function mutate(route, action, expectedStatus = 200) {
    const pending = page.waitForResponse(response => response.url().endsWith('/api/ehr/portal/' + route) && response.request().method() === 'POST', { timeout: 45000 });
    await action();
    const response = await pending, body = await response.json();
    assert.equal(response.status(), expectedStatus, route + ': ' + JSON.stringify(body));
    await page.waitForFunction(() => document.querySelector('#portal')?.getAttribute('aria-busy') !== 'true');
    return body;
  }
  const chooseMethod = method => page.locator(`[data-signin-method="${method}"]`).click();
  const submitSignIn = () => page.locator('#portal-signin-submit').click();
  const choosePatient = patientId => page.locator(`.portal-patient-choices [data-code="${code(patientId)}"]`).click();
  async function checkSignInFields(expected = []) {
    for (const id of ['portal-code', 'portal-phone', 'portal-certificate']) assert.equal(await page.locator('#' + id).isVisible(), expected.includes(id), id + ' is shown only for its sign-in method');
  }
  async function phoneChallenge(method = 'smart-id') {
    const challenge = await mutate('session/' + method, submitSignIn);
    assert.ok(challenge.challengeId);
    assert.match(challenge.verificationCode, /^[0-9]{4}$/);
    assert.equal('patient' in challenge, false, 'A phone challenge does not disclose the patient record');
    await page.locator('[data-phone-confirm]').waitFor();
    assert.equal((await page.request.get(url + '/api/ehr/portal/me')).status(), 401, 'A verification code alone does not sign in');
    return challenge;
  }
  async function signIn(patientId, method = 'smart-id') {
    await chooseMethod(method);
    if (method === 'id-card') {
      await page.locator('#portal-certificate').selectOption(code(patientId));
      await mutate('session/id-card', submitSignIn);
    } else {
      await page.locator('#portal-code').fill(code(patientId));
      if (method === 'mobile-id') await page.locator('#portal-phone').fill('+37255550301');
      await phoneChallenge(method);
      await mutate('session/' + method, () => page.locator('[data-phone-confirm]').click());
    }
    await page.locator('nav [data-tab="overview"]').waitFor();
    assert.equal((await me()).patient.personalCode, code(patientId));
  }
  const snapshot = async name => {
    await fits(name);
    await page.screenshot({ path: path.join(screenshots, name + '.png'), fullPage: true, animations: 'disabled' });
  };
  const messageField = () => page.locator('#portal-message-text');
  const fillMessage = async value => {
    const surface = page.locator('#portal-message .rich-text-surface');
    if (await surface.isVisible()) await surface.fill(value);
    else await messageField().fill(value);
  };

  assert.equal((await page.goto(url + '/portal?source=demo')).status(), 200);
  assert.equal(page.url(), url + '/portal/?source=demo');
  assert.ok(await page.evaluate(() => Array.from(document.styleSheets).some(sheet => sheet.href === location.origin + '/portal/portal.css' && sheet.cssRules.length)), 'Portal stylesheet loaded');
  await page.locator('#portal-sign-in').waitFor();
  await checkSignInFields();
  assert.equal(await page.locator('#portal-signin-submit').isVisible(), false, 'Choose a sign-in method before showing inputs and submit');
  await snapshot('signin-en-desktop');
  await choosePatient('DEMO-2062');
  assert.equal(await page.locator('[data-signin-method="smart-id"]').getAttribute('aria-pressed'), 'true', 'A featured patient chooses Smart-ID when no method is selected');
  assert.equal(await page.locator('#portal-code').inputValue(), code('DEMO-2062'));
  for (const [method, fields] of [['smart-id', ['portal-code']], ['mobile-id', ['portal-code', 'portal-phone']], ['id-card', ['portal-certificate']]]) {
    const button = page.locator(`[data-signin-method="${method}"]`);
    assert.equal(await button.locator('svg[aria-hidden="true"]').count(), 1, method + ' has an icon');
    assert.ok((await button.innerText()).trim(), method + ' has an accessible name');
    await chooseMethod(method);
    await checkSignInFields(fields);
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-signin-method][aria-pressed="true"]').count(), 1);
  }
  await chooseMethod('smart-id');
  await page.locator('#portal-code').fill('');
  let beforeAuth = authRequests.length;
  await submitSignIn();
  assert.equal(await page.locator('#portal-code').evaluate(input => input.checkValidity()), false);
  assert.equal(authRequests.length, beforeAuth, 'An empty personal code is refused before a request');
  await page.locator('#portal-code').fill('123');
  await submitSignIn();
  assert.equal(await page.locator('#portal-code').evaluate(input => input.checkValidity()), false);
  assert.equal(authRequests.length, beforeAuth, 'A malformed personal code is refused before a request');
  assert.equal(await page.locator('#portal-code').inputValue(), '123', 'An invalid personal code remains available for correction');
  await page.locator('#portal-code').fill('00000000000');
  await mutate('session/smart-id', submitSignIn, 401);
  assert.equal(await page.locator('#portal-code').inputValue(), '00000000000', 'An unknown demo code stays available for correction');

  await choosePatient('DEMO-2062');
  const initialChallenge = await phoneChallenge();
  await snapshot('signin-en-smart-id-challenge-desktop');
  await page.locator('[data-language="et"]').click();
  assert.equal(await page.locator('#portal-code').inputValue(), code('DEMO-2062'), 'Changing language preserves the pending identity');
  assert.ok((await page.locator('#portal-challenge').innerText()).includes(initialChallenge.verificationCode), 'Changing language preserves the pending challenge');
  await snapshot('signin-et-smart-id-challenge-desktop');
  await page.locator('[data-language="en"]').click();
  beforeAuth = authRequests.length;
  await page.locator('#portal-code').press('Enter');
  assert.equal(authRequests.length, beforeAuth, 'Enter preserves a pending phone challenge');
  assert.equal(await page.locator('[data-phone-confirm]').evaluate(button => button === document.activeElement), true, 'Enter focuses explicit phone confirmation');
  await chooseMethod('mobile-id');
  assert.equal(await page.locator('[data-phone-confirm]').isVisible(), false, 'Changing methods clears the old challenge');
  await choosePatient('DEMO-2062');
  await page.locator('#portal-phone').fill('');
  beforeAuth = authRequests.length;
  await submitSignIn();
  assert.equal(await page.locator('#portal-phone').evaluate(input => input.checkValidity()), false);
  assert.equal(authRequests.length, beforeAuth, 'An empty Mobile-ID phone number is refused before a request');
  await page.locator('#portal-phone').fill('55550301');
  await submitSignIn();
  assert.equal(await page.locator('#portal-phone').evaluate(input => input.checkValidity()), false);
  assert.equal(authRequests.length, beforeAuth, 'A phone number without country code is refused before a request');
  assert.equal(await page.locator('#portal-phone').inputValue(), '55550301');
  await page.locator('#portal-phone').fill('+37255550301');
  const mobileChallenge = await phoneChallenge('mobile-id');
  await page.setViewportSize({ width: 390, height: 1000 });
  await snapshot('signin-en-mobile-id-challenge-mobile');
  await page.locator('[data-language="et"]').click();
  assert.equal(await page.locator('#portal-phone').inputValue(), '+37255550301', 'Changing language preserves the Mobile-ID phone');
  assert.ok((await page.locator('#portal-challenge').innerText()).includes(mobileChallenge.verificationCode));
  await snapshot('signin-et-mobile-id-challenge-mobile');
  await page.locator('[data-language="en"]').click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#portal-phone').fill('+37255550302');
  assert.equal(await page.locator('[data-phone-confirm]').isVisible(), false, 'Editing the phone clears its challenge');
  await phoneChallenge('mobile-id');
  await choosePatient('DEMO-2048');
  assert.equal(await page.locator('[data-phone-confirm]').isVisible(), false, 'Changing the demo patient clears its challenge');
  await phoneChallenge('mobile-id');
  await page.locator('#portal-code').fill(code('DEMO-2062'));
  assert.equal(await page.locator('[data-phone-confirm]').isVisible(), false, 'Editing the personal code clears its challenge');
  await chooseMethod('id-card');
  await page.locator('#portal-certificate').selectOption('');
  beforeAuth = authRequests.length;
  await submitSignIn();
  assert.equal(await page.locator('#portal-certificate').evaluate(input => input.checkValidity()), false);
  assert.equal(authRequests.length, beforeAuth, 'An empty ID-card certificate is refused before a request');
  await page.keyboard.press('Escape'); // Dismiss the certificate search opened by required-field validation.
  await choosePatient('DEMO-2048');
  assert.equal(await page.locator('#portal-certificate').inputValue(), code('DEMO-2048'), 'A demo patient selects its ID-card certificate');
  await mutate('session/id-card', submitSignIn);
  assert.equal((await me()).patient.personalCode, code('DEMO-2048'));
  assert.deepEqual(authRequests.at(-1).data, { personalCode: code('DEMO-2048') }, 'ID-card sends the selected certificate identity without phone credentials');
  // A planned restart takes effect at the start of its Tallinn calendar day.
  const restartPath = '/home-medications/home-maya-ibuprofen/confirm';
  await staffCall('/patients/DEMO-2048/access', { reason: { kind: 'treatment' } });
  await staffCall(restartPath, { expectedVersion: 1, from: '2026-12-05' });
  await page.reload();
  await tab('health');
  await page.locator('[data-health="medicines"]').click();
  const ibuprofen = page.locator('.portal-record-list li').filter({ has: page.getByText('Ibuprofen', { exact: true }) });
  await ibuprofen.getByText('Not yet started', { exact: true }).waitFor();
  assert.match(await ibuprofen.innerText(), /First day: 5 Dec 2026/);
  assert.equal(await ibuprofen.getByText('Taking', { exact: true }).count(), 0);
  await page.locator('.portal-user').click();
  await page.locator('[data-language="et"]').click();
  const ibuprofeen = page.locator('.portal-record-list li').filter({ has: page.getByText('Ibuprofeen', { exact: true }) });
  await page.setViewportSize({ width: 390, height: 844 });
  await ibuprofeen.getByText('Ei ole veel alustatud', { exact: true }).waitFor();
  assert.match(await ibuprofeen.innerText(), /Esimene päev: 5\..*2026/);
  await fits('First day in Estonian on a phone');
  await setClock('2026-12-05T00:00');
  await page.reload();
  await ibuprofeen.getByText('Ei ole veel alustatud', { exact: true }).waitFor({ state: 'detached' });
  assert.match(await ibuprofeen.innerText(), /Esimene päev: 5\..*2026/);
  await page.locator('.portal-user').click();
  await page.locator('[data-language="en"]').click();
  await ibuprofen.getByText('Taking', { exact: true }).waitFor();
  await staffCall(restartPath, { expectedVersion: 2, from: '2026-12-05', fromTime: '20:00' });
  await setClock('2026-12-05T19:59');
  await page.reload();
  await ibuprofen.getByText('Not yet started', { exact: true }).waitFor();
  assert.match(await ibuprofen.innerText(), /5 Dec 2026 20:00/);
  await setClock('2026-12-05T20:00');
  await page.reload();
  await ibuprofen.getByText('Taking', { exact: true }).waitFor();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await setClock('2026-12-04T10:30');
  await mutate('logout', () => page.locator('[data-action="sign-out"]:visible').first().click());
  await checkSignInFields();
  await signIn('DEMO-2062');
  await snapshot('overview-en-desktop');
  assert.equal((await page.request.get(url + '/api/ehr/workspace')).status(), 401, 'Portal identity grants no staff access');

  // An unsent message survives navigation and language changes; successful send clears that draft.
  await tab('messages');
  const draft = 'Could we discuss my home measurements at the follow-up?';
  await fillMessage(draft);
  await tab('health');
  await page.goBack();
  await page.locator('#portal-message').waitFor();
  assert.equal(await messageField().inputValue(), draft, 'Back restores the previous section and its message draft');
  await page.goForward();
  await page.locator('#portal-health-search').waitFor();
  await tab('messages');
  assert.equal(await messageField().inputValue(), draft, 'Message draft survives navigation');
  assert.ok((await page.locator('#portal-message .rich-text-surface').innerText()).includes(draft), 'The visible editor restores the message draft');
  await page.locator('.portal-user').click();
  await page.locator('[data-language="et"]').click();
  assert.equal(await messageField().inputValue(), draft, 'Message draft survives language change');
  assert.ok((await page.locator('#portal-message .rich-text-surface').innerText()).includes(draft), 'The visible editor restores the draft after changing language');
  assert.equal(await page.locator('html').getAttribute('lang'), 'et');
  await page.locator('.portal-user').click();
  await page.locator('[data-language="en"]').click();
  await mutate('messages', () => page.locator('#portal-message button[type="submit"]').click());
  assert.equal(await messageField().inputValue(), '', 'Sent message draft clears');
  assert.ok((await me()).messages.some(item => item.from === 'patient' && item.text === draft));
  await snapshot('messages-en-desktop');
  await page.reload();
  await page.locator('#portal-message').waitFor();
  assert.ok((await page.locator('main').innerText()).includes(draft), 'Saved message survives reload and current section is restored');
  await page.locator('.portal-skip').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.id === 'portal-main');
  assert.equal(await page.locator('nav [data-tab="messages"]').getAttribute('aria-current'), 'page', 'Skip to content keeps the current section');

  // A refused measurement keeps the patient input so it can be corrected.
  await tab('measurements');
  assert.equal(await page.locator('[data-measurement="pdExchange"]').count(), 0, 'No PD action without ongoing PD');
  await page.locator('[data-measurement="glucose"]').click();
  for (const [width, language] of [[1440, 'en'], [820, 'et'], [390, 'et']]) {
    await page.setViewportSize({ width, height: 800 });
    await page.locator('.portal-user').click();
    await page.locator(`[data-language="${language}"]`).click();
    const measuredAt = page.locator('#portal-measured-at');
    await measuredAt.fill('03122026 9');
    await measuredAt.press('Tab');
    assert.equal(await measuredAt.inputValue(), language === 'et' ? '03.12.2026 09:00' : '03/12/2026 09:00');
    await page.locator('#portal-measurement .date-time-picker-button').click();
    const picker = page.locator('#portal-measurement .date-picker-popover:popover-open');
    await picker.waitFor();
    assert.ok(await picker.evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'Shared calendar fits the popup');
    assert.ok(await picker.locator('[data-calendar-day="2026-12-05"]').isDisabled());
    await page.screenshot({ path: path.join(screenshots, 'measurement-picker-' + width + '.png') });
    await picker.locator('[data-calendar-day="2026-12-03"]').click();
    await picker.locator('[data-clock-toggle]').click();
    await page.screenshot({ path: path.join(screenshots, 'measurement-options-' + width + '.png') });
    await picker.locator('[data-clock-hour="09"]').click();
    await picker.locator('[data-clock-minute="15"]').click();
    await picker.locator('[data-picker-apply]').click();
    assert.match(await page.locator('#portal-measured-at').inputValue(), /09:15$/);
  }
  await page.locator('[data-value="glucose"]').fill('6,2');
  const manual = await mutate('measurements', () => page.locator('#portal-measurement button[type="submit"]').click());
  assert.ok(manual.measurements.some(row => row.values.glucose === 6.2 && row.at === '2026-12-03T07:15:00.000Z'));
  await page.locator('[data-value="glucose"]').fill('5,7');
  await mutate('measurements', () => page.locator('#portal-measurement button[type="submit"]').click());
  await mutate('measurements/demo-cgm', () => page.locator('[data-sync-cgm]').click());
  const sensor = '[data-home-series="demoCGM"]';
  await page.locator(sensor).waitFor();
  assert.equal(await page.locator(sensor + ' circle').count(), 12);
  await page.evaluate(() => window.scrollTo(0, 0));
  await snapshot('measurements-et-mobile');
  await page.locator('.portal-user').click();
  await page.locator('#portal-profile [data-tab="profile"]').click();
  await page.locator('nav [data-tab="profile"][aria-current="page"]').waitFor();
  await tab('measurements');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('.portal-user').click();
  await page.locator('[data-language="en"]').click();
  await page.locator('[data-measurement="bloodPressure"]').click();
  await page.locator('[data-value="systolic"]').fill('80');
  await page.locator('[data-value="diastolic"]').fill('96');
  const beforeMeasurement = (await me()).measurements.length;
  await page.locator('#portal-measurement button[type="submit"]').click();
  await page.locator('[role="alert"]').waitFor();
  assert.equal((await me()).measurements.length, beforeMeasurement, 'Invalid blood pressure is not saved');
  assert.equal(await page.locator('[data-value="systolic"]').inputValue(), '80');
  assert.equal(await page.locator('[data-value="diastolic"]').inputValue(), '96');
  await page.locator('[data-value="systolic"]').fill('152');
  const measured = await mutate('measurements', () => page.locator('#portal-measurement button[type="submit"]').click());
  assert.ok(measured.measurements.some(item => item.type === 'bloodPressure' && item.values.systolic === 152 && item.flagged));
  await page.locator('[data-measurement="weight"]').click();
  await page.locator('[data-value="weight"]').fill('72.5');
  await mutate('measurements', () => page.locator('#portal-measurement button[type="submit"]').click());
  assert.ok((await me()).measurements.some(item => item.type === 'weight' && item.values.weight === 72.5));
  await snapshot('measurements-en-desktop');
  const clinician = await staff.newPage();
  clinician.on('pageerror', error => errors.push(error.message));
  await clinician.goto(url + '/');
  await clinician.locator('.workarea-nav [data-care="patients"]').click();
  await clickChartControl(clinician.locator('[data-patient-scope="all"]'));
  await clinician.locator('tr [data-patient="DEMO-2062"]').first().click();
  await clinician.locator('.care-nav [data-care="flowsheet"]').click();
  await clinician.locator('[data-nu-home]').click();
  const chart = clinician.locator('#detail-dialog ' + sensor);
  await chart.waitFor();
  assert.equal(await chart.locator('circle').count(), 12);
  assert.equal(await clinician.locator('#detail-dialog [data-home-series="glucose"] circle').count(), 2);
  await clinician.screenshot({ path: path.join(screenshots, 'home-flowsheet.png') });
  await chart.locator('summary').click();
  assert.equal(await chart.locator('details time').count(), 12);
  await clinician.keyboard.press('Escape');
  await clinician.locator('.care-nav [data-care="exchange"]').click();
  await clinician.locator('.ix-exchange ' + sensor + ' svg').waitFor();
  assert.ok(await clinician.locator('.ix-exchange [data-home-series="bloodPressure"]').isVisible());
  await clinician.close();

  await tab('consents');
  await page.locator('#portal-consents [name="research"]').check();
  await page.locator('#portal-consents [name="reminders"]').uncheck();
  await mutate('consents', () => page.locator('#portal-consents button[type="submit"]').click());
  assert.deepEqual([(await me()).consents.research, (await me()).reminders.length], [true, 0]);
  await page.reload();
  await page.locator('#portal-consents').waitFor();
  assert.equal(await page.locator('#portal-consents [name="research"]').isChecked(), true);
  assert.equal(await page.locator('#portal-consents [name="reminders"]').isChecked(), false);

  await tab('questionnaires');
  const questionnaire = page.locator('form[data-questionnaire]');
  const questionnaireId = await questionnaire.getAttribute('data-questionnaire');
  for (const fieldset of await questionnaire.locator('fieldset').all()) await fieldset.locator('input[type="radio"]').nth(1).check();
  await tab('overview');
  await tab('questionnaires');
  assert.equal(await questionnaire.locator('input[type="radio"]:checked').count(), 5, 'Questionnaire draft survives navigation');
  await mutate('questionnaires/' + questionnaireId, () => questionnaire.locator('button[type="submit"]').click());
  const completed = (await me()).questionnaires.find(item => item.id === questionnaireId);
  assert.deepEqual([completed.status, completed.score], ['Completed', 5]);

  await tab('appointments');
  assert.ok((await me()).appointments.some(item => item.id === 'APT-NORA' && item.status === 'Booked'));
  // Punctuation/newlines are valid record text and must remain inside a single escaped calendar property.
  const confirmationRoute = '**/api/ehr/portal/appointments/APT-NORA/confirm';
  await page.route(confirmationRoute, async route => {
    const response = await route.fetch(), view = await response.json();
    view.appointments.find(item => item.id === 'APT-NORA').room = 'Consultation, 2; east\\wing\nLevel 2';
    await route.fulfill({ response, json: view });
  });
  await mutate('appointments/APT-NORA/confirm', () => page.locator('[data-confirm="APT-NORA"]').click());
  await page.unroute(confirmationRoute);
  assert.equal((await me()).appointments.find(item => item.id === 'APT-NORA').confirmed, true);
  const pendingDownload = page.waitForEvent('download');
  await page.locator('[data-calendar="APT-NORA"]').click();
  const download = await pendingDownload, calendarPath = path.join(directory, 'appointment.ics');
  assert.equal(download.suggestedFilename(), 'ehis-appointment.ics');
  await download.saveAs(calendarPath);
  const calendar = await readFile(calendarPath, 'utf8');
  assert.ok(calendar.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(calendar.includes('DTSTART:20261204T093000Z\r\n'));
  assert.ok(calendar.includes('DTEND:20261204T100000Z\r\n'));
  assert.ok(calendar.includes('SUMMARY:Follow-up visit\r\n'));
  assert.ok(calendar.includes('LOCATION:Internal medicine · Consultation\\, 2\\; east\\\\wing\\nLevel 2\r\n'), 'Calendar escapes commas, semicolons, backslashes and newlines');
  assert.ok(calendar.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n'));
  assert.equal(/(?<!\r)\n/.test(calendar), false, 'Calendar uses RFC 5545 CRLF line endings');
  await page.reload();
  const report = page.locator('#report-APT-NORA');
  await report.waitFor({ state: 'attached' });
  assert.equal(await page.locator('[data-cancel="APT-NORA"]').count(), 0);
  await report.locator('xpath=ancestor::details[1]/summary').click();
  await report.locator('[name="reason"]').fill('Transport unavailable');
  await mutate('appointments/APT-NORA/report', () => report.locator('button[type="submit"]').click());
  assert.equal((await me()).appointments.find(item => item.id === 'APT-NORA').status, 'Booked');
  await staffCall('/patients/DEMO-2062/access', { reason: { kind: 'treatment' } });
  const scheduler = await staff.newPage();
  scheduler.on('pageerror', error => errors.push(error.message));
  await scheduler.goto(url + '/');
  await scheduler.locator('.workarea-nav [data-care="schedule"]').click();
  const reportCard = scheduler.locator('[data-resolve-request="reservation:APT-NORA"]');
  assert.match(await reportCard.locator('xpath=ancestor::article[1]').innerText(), /Transport unavailable/);
  await reportCard.click();
  const resolution = scheduler.waitForResponse(response => response.url().endsWith('/reservations/resolve'));
  await scheduler.locator('button[form="resolve-request"]').click();
  assert.equal((await resolution).status(), 200);
  await scheduler.close();
  await staffCall('/appointments/APT-NORA/move', { expectedVersion: 1, start: '2026-12-16T09:00:00+02:00', confirmWarnings: true });
  await page.reload();
  const preferences = page.locator('[id^="preferences-APT-NORA"]');
  for (const language of ['et', 'en']) {
    await page.locator('.portal-user').click();
    await page.locator(`[data-language="${language}"]`).click();
    await preferences.locator('xpath=ancestor::details[1]/summary').click();
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await snapshot('reservation-' + language + '-' + width);
    }
  }
  await preferences.locator('[name="auto"]').check();
  await preferences.locator('[name="exchange"]').check();
  await preferences.locator('[name="notice"]').fill('96');
  await mutate('appointments/APT-NORA/request', () => preferences.locator('button[type="submit"]').click());
  assert.equal((await me()).appointments.find(item => item.id === 'APT-NORA').version, 3);
  await page.locator('[data-times="APT-NORA"] summary').click();
  const move = page.locator('#move-APT-NORA');
  await move.locator('.reservation-times label').last().click();
  await mutate('appointments/APT-NORA/move', () => move.locator('button[type="submit"]').click());
  await page.locator('[data-cancel="APT-NORA"]').waitFor({ state: 'attached' });
  await snapshot('appointments-en-desktop');
  const cancellation = page.locator('[data-cancel="APT-NORA"]');
  const details = cancellation.locator('xpath=ancestor::details[1]');
  if (await details.count()) await details.locator('summary').click();
  await cancellation.locator('[name="reason"]').fill('I need to arrange another time.');
  await mutate('appointments/APT-NORA/cancel', () => cancellation.locator('button[type="submit"]').click());
  assert.equal((await me()).appointments.find(item => item.id === 'APT-NORA').status, 'Cancelled');

  await tab('access');
  assert.ok((await page.locator('main').innerText()).includes('Andres Mägi'), 'Patient can review chart access');
  await tab('health');
  await page.locator('[data-health="results"]').click();
  await page.locator('#portal-health-search').fill('zzzz-unmatched-test');
  assert.equal(await page.locator('main table tbody tr:visible').count(), 0, 'Unmatched health search hides result rows');
  await page.locator('#portal-health-search').fill('');

  // Every section remains reachable and contained on phones in either supported language.
  for (const language of ['en', 'et']) {
    await page.locator('.portal-user').click();
    await page.locator(`[data-language="${language}"]`).click();
    assert.equal(await page.locator('html').getAttribute('lang'), language);
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const id of ['overview', 'appointments', 'health', 'messages', 'measurements', 'questionnaires', 'consents', 'access', 'profile']) {
        await tab(id);
        if (id === 'health') {
          await page.locator('[data-health="results"]').click();
          const stool = page.locator('.portal-results tbody tr').filter({ hasText: 'C. difficile' });
          assert.equal(await stool.count(), 2);
          assert.equal(await stool.filter({ hasText: language === 'et' ? 'Negatiivne' : 'Negative' }).count(), 2);
          assert.ok(await stool.filter({ hasText: language === 'et' ? 'Toksiini geeni PCR' : 'Toxin gene PCR' }).isVisible());
        }
        if (id === 'consents' && language === 'et') {
          assert.equal(await page.locator('#portal-consents button[type="submit"]').innerText(), 'Salvesta valikud');
          assert.ok((await page.locator('main').innerText()).includes('Sinu valikud'));
        }
        if (id === 'access') {
          const refusal = page.locator('main tr').filter({ hasText: 'Demo investigator' });
          assert.ok(await refusal.isVisible());
          assert.ok((await refusal.innerText()).includes(language === 'et' ? 'Dokumentide väljastamisest keelduti' : 'Document release declined'));
          assert.ok(!(await page.locator('main').textContent()).includes('Internal decision note'));
          assert.ok(await page.locator('#privacy-request').evaluate(form => form.getBoundingClientRect().top < document.querySelector('main table').getBoundingClientRect().top));
        }
        await fits(language + '/' + width + '/' + id);
        if (width !== 820 && ['overview', 'health', 'profile'].includes(id)) await snapshot(`${id}-${language}-${width === 390 ? 'mobile' : 'desktop'}`);
      }
    }
  }

  // The next patient gets neither the previous patient's record nor their unsent message.
  await tab('messages');
  await fillMessage('Private draft that belongs only to Nora.');
  await mutate('logout', () => page.locator('[data-action="sign-out"]:visible').first().click());
  await page.locator('#portal-sign-in').waitFor();
  await snapshot('signin-et-mobile');
  for (const language of ['en', 'et']) {
    await page.locator(`[data-language="${language}"]`).click();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const [method, fields] of [['smart-id', ['portal-code']], ['mobile-id', ['portal-code', 'portal-phone']], ['id-card', ['portal-certificate']]]) {
        await chooseMethod(method);
        await checkSignInFields(fields);
        await snapshot(`signin-${language}-${method}-${width === 390 ? 'mobile' : 'desktop'}`);
      }
    }
  }
  assert.ok((await staff.request.post(url + '/api/ehr/notes', { headers: { 'X-Demo-Role': 'clinician' }, data: {
    patientId: 'DEMO-2048', encounterId: 'current', kind: 'patient-instructions', status: 'Signed',
    body: 'Sinu raviplaan:\nPuhka ja joo piisavalt vett.\n\nRavimid ja kõrvaltoimed:\n- Võta ravimeid iga päev.\n- Iivelduse korral helista meile.\n\nMillal meiega ühendust võtta:\nKui palavik tõuseb üle 38 kraadi.\n\nJärgmine visiit:\n',
  } })).ok());
  await signIn('DEMO-2048', 'mobile-id');
  await tab('health');
  await page.locator('[data-health="results"]').click();
  const translatedTestName = (await page.locator('main table tbody tr th').first().innerText()).trim();
  await page.locator('#portal-health-search').fill(translatedTestName);
  assert.ok(await page.locator('main table tbody tr:visible').count() > 0, 'Searching by a visible Estonian test name returns its record');
  assert.ok((await page.locator('main table tbody tr:visible').first().innerText()).includes(translatedTestName));
  await page.locator('#portal-health-search').fill('');
  await page.locator('[data-health="reports"]').click();
  const instructions = page.locator('.portal-record-list .note-sections').first();
  assert.deepEqual(await instructions.locator('h3').allInnerTexts(), ['Sinu raviplaan', 'Ravimid ja kõrvaltoimed', 'Millal meiega ühendust võtta']);
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const title = await instructions.locator('h3').first().boundingBox(), text = await instructions.locator('section>.rich-text').first().boundingBox();
    assert.ok(width === 390 ? text.y > title.y : text.x > title.x + 100, 'Section names sit beside the instructions, or above them on a phone');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await instructions.locator('xpath=ancestor::section[1]').screenshot({ path: path.join(screenshots, `instructions-et-${width}.png`), animations: 'disabled' });
  }
  const discharge = page.locator('.portal-document').first();
  assert.equal(await discharge.getAttribute('open'), null, 'The print check starts with a collapsed discharge summary');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('.portal-sidebar').isVisible(), false, 'Printed health record hides navigation');
  const printedIdentity = await page.locator('.portal-print-header').innerText();
  assert.ok(printedIdentity.includes('Maya Bennett') && printedIdentity.includes(code('DEMO-2048')), 'Printed record identifies its patient');
  assert.equal(await discharge.evaluate(element => getComputedStyle(element, '::details-content').contentVisibility), 'visible', 'Print expands closed discharge summary content');
  assert.equal(await discharge.locator('.portal-document-section').first().evaluate(element => element.getBoundingClientRect().height > 0 && getComputedStyle(element).visibility === 'visible'), true, 'Expanded discharge sections occupy visible print layout');
  await page.screenshot({ path: path.join(screenshots, 'health-print.png'), fullPage: true, animations: 'disabled' });
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 390, height: 1000 });
  await tab('messages');
  assert.equal(await messageField().inputValue(), '', 'Signing out clears patient drafts');
  assert.equal((await me()).messages.some(item => item.text === draft), false, 'Messages stay with their patient');

  // A server clock advance must also remove actions from past appointments in the portal.
  await mutate('logout', () => page.locator('[data-action="sign-out"]:visible').first().click());
  await setClock('2026-12-07T10:30');
  await signIn('DEMO-2051');
  await tab('appointments');
  assert.equal(await page.locator('[data-confirm], [data-cancel]').count(), 0, 'Past appointments offer no confirm or cancel action');
  // A staff-booked dialysis session can change cities without a new-session permission.
  const dialysisStart = '2026-12-16T05:30:00.000Z';
  await staffCall('/appointments', { patientId: 'DEMO-2051', templateId: 'TPL-RILEY-HD1', start: dialysisStart, priority: 'Routine', reason: 'Haemodialysis session', visitType: 'Procedure', confirmWarnings: true });
  await page.reload();
  const dialysis = (await me()).appointments.find(item => item.start === dialysisStart);
  // Exercise a busy shared calendar without creating a real booking on a mock station.
  const availability = '**/api/ehr/portal/appointments/' + dialysis.id + '/slots?*';
  await page.route(availability, async route => {
    const response = await route.fetch(), data = await response.json();
    for (let site = 1; site <= 24; site++) for (let hour = 5; hour < 15; hour++) {
      data.slots.push({ room: 'Demo centre ' + site, templateId: 'DEMO-' + site, start: new Date(Date.UTC(2026, 11, 16, hour)).toISOString() });
    }
    await route.fulfill({ response, json: data });
  });
  const times = page.locator(`[data-times="${dialysis.id}"]`);
  for (const language of ['en', 'et']) {
    await page.locator('.portal-user').click();
    await page.locator(`[data-language="${language}"]`).click();
    await times.locator('summary').click();
    const locations = times.locator('[data-hd-room]');
    await locations.first().waitFor();
    assert.equal(await locations.count(), 6);
    const nextPage = times.locator('[data-hd-page="1"]');
    const nextBounds = await nextPage.boundingBox();
    assert.ok(nextBounds.width >= 44 && nextBounds.height >= 44);
    // A scroll hides a pending tooltip, so bring the button into view before hovering.
    await nextPage.scrollIntoViewIfNeeded();
    await nextPage.hover();
    await page.getByRole('tooltip').waitFor();
    assert.equal(await page.getByRole('tooltip').innerText(), await nextPage.getAttribute('aria-label'));
    await nextPage.tap();
    await page.getByRole('tooltip').waitFor({ state: 'hidden' });
    await times.locator('[data-hd-search]').fill('Demo centre 24');
    assert.equal(await locations.count(), 1);
    assert.equal(await times.locator('.reservation-times label').count(), 10);
    await times.locator('[data-hd-period]').selectOption('am');
    assert.equal(await times.locator('.reservation-times label').count(), 5);
    await times.locator('[data-hd-period]').selectOption('');
    await times.locator('[data-hd-search]').fill('');
    await times.locator('[data-hd-room="Demo centre 1"]').click();
    assert.equal(await times.locator('.reservation-times label').count(), 10);
    if (language === 'et') assert.match(await times.locator('summary').innerText(), /Muuda aega või asukohta/);
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await snapshot('dialysis-transfer-' + language + '-' + width);
    }
  }
  await times.locator('[data-hd-search]').fill('Parnu');
  await times.locator('.reservation-times label').first().click();
  await page.unroute(availability);
  const movedDialysis = await mutate('appointments/' + dialysis.id + '/move', () => times.locator('button[type="submit"]').click());
  assert.match(movedDialysis.appointments.find(item => item.id === dialysis.id).room, /Pärnu/);

  await staffCall('/patients/DEMO-2051/access', { reason: { kind: 'treatment' } });
  const ct = (await staffCall('/imaging-orders', { patientId: 'DEMO-2051', encounterId: 'current', studyId: 'imaging-ct',
    modality: 'ct', region: 'head', contrast: false, priority: 'Routine', question: 'Demo follow-up.', fields: {},
    scheduledAt: '2026-12-15T07:00:00.000Z' })).imagingOrders.at(-1);
  await page.reload();
  await tab('appointments');
  const ctTimes = page.locator(`[data-times="${ct.id}"]`);
  for (const language of ['en', 'et']) {
    await page.locator('.portal-user').click();
    await page.locator(`[data-language="${language}"]`).click();
    await ctTimes.locator('summary').click();
    await ctTimes.locator('[data-hd-room="Uku General Hospital"]').click();
    assert.equal(await ctTimes.locator('[data-hd-room]').count(), 3);
    await ctTimes.locator('[data-hd-hour="09"]').click();
    assert.ok(await ctTimes.locator('.reservation-times label').count() <= 12);
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await fits('CT transfer/' + language + '/' + width);
      await snapshot('ct-transfer-' + language + '-' + width);
    }
  }
  await ctTimes.locator('.reservation-times label').first().click();
  const movedCT = await mutate('appointments/' + ct.id + '/move', () => ctTimes.locator('button[type="submit"]').click());
  const transferred = movedCT.appointments.find(item => item.id === ct.id);
  assert.equal(transferred.hospitalId, 'lakeside');
  assert.equal(transferred.start, ct.scheduledAt);
  const card = page.locator('.portal-appointment').filter({ has: ctTimes });
  await card.getByText(/Uku Üldhaigla/).first().waitFor();
  assert.doesNotMatch(await card.innerText(), /Taara/);
  await page.locator('.portal-user').click();
  await page.locator('[data-language="en"]').click();
  await tab('access');
  await page.locator('#privacy-request select').selectOption('copy');
  const sentRequest = await mutate('privacy-requests', () => page.locator('#privacy-request button').click());
  assert.equal(sentRequest.privacyRequests[0].kind, 'copy');
  assert.equal(sentRequest.privacyRequests[0].decision, null);
  // Exercise the administrator's decisions on this disposable database only.
  const patientId = 'DEMO-2051', encounterId = 'review-case';
  const database = new PostgresDatabase(path.join(directory, 'ehr'));
  try {
    database.prepare('INSERT INTO encounters(patient_id,id,data) VALUES (?,?,?)').run(patientId, encounterId, JSON.stringify({
      patientId, id: encounterId, type: 'Outpatient', label: 'Old visit', start: '1989-01-03T09:00:00Z', end: '1989-01-03T10:00:00Z', status: 'Completed',
    }));
  } finally { database.close(); }
  await staffCall('/patients/' + patientId + '/access', { reason: { kind: 'treatment' } });
  const reviewer = await staff.newPage();
  reviewer.setDefaultTimeout(45000);
  reviewer.on('pageerror', error => errors.push(error.message));
  await reviewer.goto(url + '/');
  const statusLoaded = reviewer.waitForResponse(item => item.url().endsWith('/ops/status') && item.request().method() === 'GET');
  await reviewer.locator('[data-ops-module="system"]').click();
  assert.equal((await statusLoaded).status(), 200);
  await reviewer.locator('[data-ops-tab="retention"]').click();
  for (const action of ['declined', 'hold', 'release', 'erase']) {
    await reviewer.locator('[data-ops-action="' + action + '"]').first().click();
    const form = reviewer.locator('#ops-review-form');
    await form.locator('[name="reference"]').fill('TEST-01');
    if (action === 'erase') await form.locator('[name="confirm"]').fill(patientId + '/' + encounterId);
    const saved = reviewer.waitForResponse(item => item.request().method() === 'POST' && item.url().endsWith(action === 'declined' ? '/ops/privacy-requests' : '/ops/retention'));
    await reviewer.locator('button[form="ops-review-form"]').click();
    const response = await saved;
    assert.equal(response.status(), 200, action + ': ' + (response.ok() ? 'OK' : await response.text()));
    await form.waitFor({ state: 'detached' });
  }
  assert.equal((await staffCall('/ops/status', undefined, 'GET')).retentionReview.length, 0);
  assert.equal((await me()).privacyRequests[0].decision, 'declined');
  await reviewer.locator('[data-action="administration"]').first().click();
  await openAdminView(reviewer, 'settings');
  await reviewer.locator('[data-reservation-policies]').click();
  const policies = reviewer.locator('#reservation-policies');
  await policies.locator('[name="move"]').fill('50');
  assert.match(await policies.locator('[data-preview]').innerText(), /\d/);
  const savedPolicies = reviewer.waitForResponse(response => response.url().endsWith('/admin/reservations'));
  await reviewer.locator('button[form="reservation-policies"]').click();
  assert.equal((await savedPolicies).status(), 200);
  await reviewer.close();
  await page.reload();
  await page.locator('#privacy-request').waitFor();
  const portalDownload = page.waitForEvent('download');
  await page.locator('[data-download-copy]').click();
  const copy = await readJson(await (await portalDownload).createReadStream());
  assert.equal(copy.patient.personalCode, code('DEMO-2051'));
  assert.ok(Array.isArray(copy.access));
  await mutate('logout', async () => {
    await page.clock.setFixedTime(new Date(Date.now() + 16 * 60000));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  });
  await page.locator('#portal-sign-in').waitFor();
  assert.equal(await page.locator('.portal-workspace, .portal-print-header').count(), 0, 'An idle portal removes both the chart and its print copy');
  assert.deepEqual(errors, [], 'No portal JavaScript errors');
  console.log('Patient portal: Smart-ID/Mobile-ID/ID-card, phone challenge reset and confirmation, drafts, saved workflows, calendar, accessibility navigation, identity isolation, privacy review, clinical retention, JSON export, idle lock, clock and English/Estonian desktop/mobile passed.');
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  await removeTestSite(directory);
}
