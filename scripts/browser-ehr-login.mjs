// Sign-in methods and progressive fields against an isolated EHR database.
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const screenshots = path.join(root, '.local-preview', 'ehr-login');
const profileScreenshots = path.join(root, '.local-preview', 'ehr-profile');
const errors = [], requests = [];
const fields = ['signin-user', 'signin-password', 'signin-certificate-search', 'signin-personal-code', 'signin-phone'];
const methods = {
  'id-card': ['signin-certificate-search'],
  'smart-id': ['signin-personal-code'],
  'mobile-id': ['signin-personal-code', 'signin-phone'],
  password: ['signin-user', 'signin-password'],
};

await withEhrBrowser(async ({ browser, url }) => {
  await mkdir(screenshots, { recursive: true });
  await mkdir(profileScreenshots, { recursive: true });
  async function open(language = 'en', width = 1440) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: 1000 } });
    await context.addInitScript(language => localStorage.setItem('ehis.language', language), language);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (request.method() === 'POST' && /\/api\/ehr\/session(?:\/(?:smart-id|mobile-id|id-card))?$/.test(request.url())) requests.push({ url: request.url(), data: request.postDataJSON() });
    });
    await page.goto(url + '/');
    await page.locator('#signin-form').waitFor();
    return page;
  }
  const choose = (page, method) => page.locator(`[data-signin-method="${method}"]`).click();
  const account = (page, user = 'demo-piret') => page.locator(`.signin-accounts [data-user="${user}"]`).click();
  const submit = page => page.locator('#signin-submit').click();
  async function checkFields(page, expected = []) {
    for (const id of fields) assert.equal(await page.locator('#' + id).isVisible(), expected.includes(id), id + ' is visible only for its method');
  }
  async function signedIn(page, user) {
    await page.locator('#signin-form').waitFor({ state: 'hidden' });
    await page.locator('.user-menu').waitFor();
    const response = await page.request.get(url + '/api/ehr/workspace');
    assert.equal((await response.json()).currentUser.id, user);
  }
  async function challenge(page) {
    await submit(page);
    await page.locator('[data-phone-confirm]').waitFor();
    assert.match(await page.locator('#signin-second').innerText(), /\b[0-9]{4}\b/);
    assert.equal((await page.request.get(url + '/api/ehr/workspace')).status(), 401, 'A verification code alone does not sign in');
  }

  const page = await open();
  await checkFields(page);
  assert.equal(await page.locator('#signin-submit').isVisible(), false);
  await page.screenshot({ path: path.join(screenshots, 'en-desktop.png'), fullPage: true });
  for (const [method, expected] of Object.entries(methods)) {
    const button = page.locator(`[data-signin-method="${method}"]`);
    assert.equal(await button.locator('svg[aria-hidden="true"]').count(), 1, method + ' has an icon');
    assert.ok((await button.getAttribute('aria-label') || await button.innerText()).trim(), method + ' has an accessible name');
    await choose(page, method);
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-signin-method][aria-pressed="true"]').count(), 1);
    await checkFields(page, expected);
  }

  await choose(page, 'smart-id');
  let before = requests.length;
  await submit(page);
  assert.equal(await page.locator('#signin-error').isVisible(), true);
  assert.equal(requests.length, before, 'An empty personal code is refused before a request');
  await page.locator('#signin-personal-code').fill('123');
  await submit(page);
  assert.equal(await page.locator('#signin-error').isVisible(), true);
  assert.equal(requests.length, before, 'A malformed personal code is refused before a request');
  await account(page);
  await challenge(page);
  before = requests.length;
  await page.locator('#signin-personal-code').press('Enter');
  assert.equal(requests.length, before, 'Enter preserves a pending phone challenge');
  assert.equal(await page.locator('[data-phone-confirm]').evaluate(button => button === document.activeElement), true, 'Enter focuses explicit phone confirmation');
  await choose(page, 'mobile-id');
  assert.equal(await page.locator('#signin-second').isVisible(), false, 'Changing methods clears the old challenge');
  assert.equal(await page.locator('#signin-error').isVisible(), false);
  await account(page);
  before = requests.length;
  await submit(page);
  assert.equal(await page.locator('#signin-error').isVisible(), true);
  assert.equal(requests.length, before, 'An empty phone number is refused before a request');
  await page.locator('#signin-phone').fill('55550000');
  await submit(page);
  assert.equal(await page.locator('#signin-error').isVisible(), true);
  assert.equal(requests.length, before, 'A phone number without country code is refused before a request');
  await page.locator('#signin-phone').fill('+37255550000');
  await challenge(page);
  await page.locator('#signin-phone').fill('+37255550001');
  assert.equal(await page.locator('#signin-second').isVisible(), false, 'Editing the phone clears its challenge');
  await challenge(page);
  await account(page, 'demo-jaana');
  assert.equal(await page.locator('#signin-second').isVisible(), false, 'Changing the account clears its challenge');
  await challenge(page);
  await page.locator('#signin-personal-code').fill('90000000999');
  assert.equal(await page.locator('#signin-second').isVisible(), false, 'Editing the personal code clears its challenge');
  await choose(page, 'id-card');
  await account(page, 'demo-kai');
  await submit(page);
  await page.locator('#signin-error').waitFor();
  assert.match(await page.locator('#signin-error').innerText(), /revoked/i);
  await account(page);
  await submit(page);
  await signedIn(page, 'demo-piret');
  assert.deepEqual(requests.at(-1).data, { userId: 'demo-piret' }, 'ID-card sends the selected demo certificate without credentials');

  await page.locator('.user-menu').click();
  assert.equal(await page.locator('[data-action="sign-out"]').count(), 1, 'The profile offers one sign-out action');
  assert.equal(await page.locator('[data-action="user-switch"]').count(), 0, 'Account switching uses sign-out');
  assert.equal(await page.locator('#profile-language').inputValue(), 'en');
  const otherHospital = await page.locator('#profile-hospital').evaluate(select => [...select.options].find(option => option.value !== select.value).value);
  await page.locator('#profile-hospital').selectOption(otherHospital);
  await page.locator('#profile-new').fill('Unsaved profile password');
  await page.locator('#profile-repeat').fill('Unsaved profile password');
  for (const language of ['en', 'et']) for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.locator('#profile-language').selectOption(language);
    assert.equal(await page.locator('html').getAttribute('lang'), language);
    assert.equal(await page.locator('#profile-language').inputValue(), language);
    if (language === 'et') assert.equal(await page.locator('#profile-language').evaluate(select => select === document.activeElement), true, 'Language selection keeps keyboard focus');
    assert.equal(await page.locator('#profile-hospital').inputValue(), otherHospital, 'Language selection preserves the unsaved hospital');
    assert.equal(await page.locator('#profile-new').inputValue(), 'Unsaved profile password', 'Language selection preserves the unsaved password');
    assert.equal(await page.locator('#profile-repeat').inputValue(), 'Unsaved profile password');
    const lines = await page.locator('.profile-access > *').evaluateAll(elements => elements.map(element => { const rect = element.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom }; }));
    assert.equal(lines.length, 3);
    assert.ok(lines[1].top > lines[0].bottom && lines[2].top > lines[1].bottom, 'Role label, access and administrator note occupy separate lines');
    assert.equal(await page.locator('dialog[open]').evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth), true, 'Profile fits the viewport');
    await page.locator('dialog[open]').evaluate(dialog => { dialog.scrollTop = 0; });
    await page.screenshot({ path: path.join(profileScreenshots, `${language}-${width === 390 ? 'mobile' : 'desktop'}.png`), fullPage: false });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#profile-language').selectOption('en');
  assert.equal(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('ehr.seenPatients.'))), false);
  await page.evaluate(() => sessionStorage.setItem('ehr.noteDraft.test', JSON.stringify({ at: Date.now(), values: {} })));
  await page.locator('[data-action="sign-out"]').click();
  await page.locator('.signin-page').waitFor();
  assert.equal((await page.request.get(url + '/api/ehr/workspace')).status(), 401, 'Sign-out ends the previous account session');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('ehr.noteDraft.test')), null, 'Signing out removes unsaved note drafts');
  await checkFields(page);
  await choose(page, 'smart-id');
  await account(page, 'demo-siim');
  await challenge(page);
  await page.locator('[data-phone-confirm]').click();
  await signedIn(page, 'demo-siim');
  assert.ok(requests.at(-1).data.personalCode);
  assert.equal('userId' in requests.at(-1).data, false);
  assert.equal('password' in requests.at(-1).data, false);
  await page.context().close();

  const mobile = await open();
  await choose(mobile, 'mobile-id');
  await account(mobile);
  await mobile.locator('#signin-phone').fill('+37255550000');
  await challenge(mobile);
  await mobile.locator('[data-phone-confirm]').click();
  await signedIn(mobile, 'demo-piret');
  assert.equal(requests.at(-1).data.phone, '+37255550000');
  assert.equal('password' in requests.at(-1).data, false);
  assert.equal('userId' in requests.at(-1).data, false);
  await mobile.context().close();

  const password = await open();
  await account(password, 'demo-andres');
  await checkFields(password, methods.password);
  await password.locator('#signin-password').press('Enter');
  await signedIn(password, 'demo-andres');
  const settings = await password.request.put(url + '/api/ehr/admin/settings/twoFactor', { data: { value: 'all' }, headers: { 'X-Demo-Role': 'clinician' } });
  assert.equal(settings.status(), 200);
  const otp = await open();
  await account(otp, 'demo-jaana');
  await submit(otp);
  await otp.locator('#signin-code').waitFor();
  const code = (await otp.locator('.demo-authenticator').innerText()).match(/Current code: ([0-9]{6})/)[1];
  await otp.locator('#signin-code').fill(code);
  await submit(otp);
  await signedIn(otp, 'demo-jaana');
  await otp.context().close();
  await password.context().close();

  for (const language of ['en', 'et']) {
    const phone = await open(language, 390);
    await phone.screenshot({ path: path.join(screenshots, language + '-initial.png'), fullPage: true });
    for (const [method, expected] of Object.entries(methods)) {
      await choose(phone, method);
      await checkFields(phone, expected);
      assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, language + '/' + method + ' fits the phone');
    }
    await choose(phone, 'mobile-id');
    await account(phone);
    await phone.screenshot({ path: path.join(screenshots, language + '-mobile-id.png'), fullPage: true });
    await phone.context().close();
  }
  assert.deepEqual(errors, [], 'No browser script errors during sign-in');
  console.log('EHR login: sign-in methods, challenge reset, revoked certificate, sign-out and account change, profile dropdown and drafts, stacked access, OTP and English/Estonian desktop/mobile layouts passed.');
});
