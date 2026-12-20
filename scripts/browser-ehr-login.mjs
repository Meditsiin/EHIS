// Sign-in methods and progressive fields against an isolated EHR database.
import { openAdminView } from './browser-ehr-controls.mjs';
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
  async function open(language = 'en', width = 1440, hasTouch = false) {
    const context = await browser.newContext({ hasTouch, locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width, height: 1000 } });
    await context.addInitScript(language => {
      if (!localStorage.getItem('ehis.language')) localStorage.setItem('ehis.language', language);
    }, language);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (request.method() === 'POST' && /\/api\/ehr\/session(?:\/(?:smart-id|mobile-id|id-card))?$/.test(request.url())) requests.push({ url: request.url(), data: request.postDataJSON() });
    });
    await page.goto(url + '/');
    await page.locator('#signin-form').waitFor({ timeout: 30000 }).catch(error => {
      assert.deepEqual(errors, [], 'No script errors before sign-in');
      throw error;
    });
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
  async function checkHeader(page, language) {
    const label = language === 'et' ? 'Logi välja' : 'Sign out';
    const exit = page.locator('.header-actions').getByRole('button', { name: label, exact: true });
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await exit.waitFor();
      assert.equal(await exit.innerText(), '', 'The staff header uses only the exit icon');
      assert.equal(await exit.getAttribute('title'), label);
      assert.equal(await exit.getAttribute('aria-label'), label);
      assert.equal(await exit.locator('svg[aria-hidden="true"]').isVisible(), true);
      const avatar = await page.locator('.user-menu').boundingBox();
      const button = await exit.boundingBox();
      assert.ok(button.x >= avatar.x + avatar.width && button.x + button.width <= width);
      assert.ok(Math.abs(button.y - avatar.y) < 4, 'Sign out fits next to the profile');
      if (await page.evaluate(() => matchMedia('(any-pointer:coarse)').matches)) {
        assert.ok([avatar, button].every(box => box.width >= 44 && box.height >= 44));
        assert.ok(await page.locator('.topbar').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        const message = page.locator('.header-actions .pc-message');
        const target = await message.boundingBox();
        assert.ok(target.height >= 44 && target.width >= (width === 390 ? 36 : 44));
        assert.ok(await page.locator('.header-patient .patient-name').evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'The sample name still fits');
        await message.hover();
        const tip = page.getByRole('tooltip');
        await tip.waitFor();
        assert.equal(await tip.innerText(), await message.getAttribute('aria-label'));
        const box = await tip.boundingBox();
        assert.ok(box.x >= 0 && box.x + box.width <= width);
        await page.keyboard.press('Escape');
      }
      await page.locator('.topbar').screenshot({ path: path.join(screenshots, `header-${language}-${width}.png`) });
    }
    const tooltip = page.getByRole('tooltip');
    await page.locator('.user-menu').press('Tab');
    await tooltip.waitFor();
    assert.equal(await tooltip.innerText(), label);
    const bounds = await tooltip.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 1440);
    await page.keyboard.press('Escape');
    await tooltip.waitFor({ state: 'hidden' });
    assert.ok(await exit.evaluate(button => button === document.activeElement));
    await page.locator('.user-menu').hover();
    await tooltip.waitFor();
    await tooltip.hover();
    assert.ok(await tooltip.isVisible(), 'The pointer can move onto the tooltip');
    await page.mouse.move(10, 10);
    await tooltip.waitFor({ state: 'hidden' });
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
  assert.equal(await page.locator('.signin-accounts [aria-pressed="true"]').getAttribute('data-user'), 'demo-piret');
  assert.match(await page.locator('#signin-submit').innerText(), /Piret Nõmm/);
  const pending = Promise.withResolvers();
  await page.route('**/api/ehr/session/smart-id', async route => {
    await pending.promise;
    await route.continue();
  }, { times: 1 });
  const challengeStarted = challenge(page);
  try {
    await page.locator('#signin-submit[aria-busy="true"]').waitFor();
    assert.equal(await page.locator('#signin-submit').isDisabled(), true);
    assert.equal(await page.locator('#signin-submit').textContent(), 'Signing in…');
  } finally { pending.resolve(); }
  await challengeStarted;
  assert.equal(await page.locator('#signin-submit').getAttribute('aria-busy'), null);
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
  await checkHeader(page, 'en');
  assert.deepEqual(requests.at(-1).data, { userId: 'demo-piret' }, 'ID-card sends the selected demo certificate without credentials');

  await page.locator('.user-menu').click();
  assert.equal(await page.locator('dialog [data-action="sign-out"]').count(), 1, 'The profile still offers sign-out');
  const close = page.locator('dialog[open] .close-button').first();
  await close.hover();
  await page.getByRole('tooltip').waitFor();
  assert.equal(await page.getByRole('tooltip').innerText(), await close.getAttribute('aria-label'));
  await page.keyboard.press('Escape');
  assert.ok(await close.isVisible(), 'Escape dismisses the tooltip without closing the dialog');
  assert.equal(await page.locator('[data-action="user-switch"]').count(), 0, 'Account switching uses sign-out');
  assert.equal(await page.locator('#profile-language').inputValue(), 'en');
  assert.equal(await page.locator('#profile-theme').inputValue(), 'light');
  await page.locator('#profile-theme').selectOption('dark');
  const otherHospital = await page.locator('#profile-hospital').evaluate(select => [...select.options].find(option => option.value !== select.value).value);
  await page.locator('#profile-hospital').selectOption(otherHospital);
  await page.locator('#profile-start-area').selectOption('ward');
  await page.locator('#profile-ward-search').fill('4A');
  await page.locator('[data-choice-value="4a"]').click();
  await page.locator('#profile-ward-mode').selectOption('list');
  await page.locator('#profile-chartTab').selectOption('documentation');
  await page.locator('#profile-patientBadges').uncheck();
  await page.locator('#profile-phrases summary').click();
  await page.locator('[data-profile-add-phrase]').click();
  await page.locator('.profile-phrase input').fill('demo');
  await page.locator('.profile-phrase textarea').fill('Fictional note.');
  await page.locator('.profile-password summary').click();
  await page.locator('#profile-new').fill('Unsaved profile password');
  await page.locator('#profile-repeat').fill('Unsaved profile password');
  for (const language of ['en', 'et']) for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.locator('#profile-language').selectOption(language);
    assert.equal(await page.locator('html').getAttribute('lang'), language);
    assert.equal(await page.locator('#profile-language').inputValue(), language);
    assert.equal(await page.locator('#profile-theme').inputValue(), 'dark');
    assert.equal(await page.locator('#profile-theme option:checked').innerText(), language === 'et' ? 'Tume' : 'Dark');
    assert.ok((await page.locator('#profile-language').boundingBox()).width <= 160);
    assert.equal(await page.locator('#profile-start-area').inputValue(), 'ward');
    assert.equal(await page.locator('#profile-ward').inputValue(), '4a');
    assert.equal(await page.locator('#profile-ward-search').inputValue(), await page.locator('#profile-ward option:checked').innerText());
    assert.equal(await page.locator('#profile-ward-mode').inputValue(), 'list');
    assert.equal(await page.locator('#profile-chartTab').inputValue(), 'documentation');
    assert.equal(await page.locator('#profile-patientBadges').isChecked(), false);
    assert.equal(await page.locator('.profile-phrase textarea').inputValue(), 'Fictional note.');
    if (language === 'et') assert.equal(await page.locator('#profile-language').evaluate(select => select === document.activeElement), true, 'Language selection keeps keyboard focus');
    assert.equal(await page.locator('#profile-hospital').inputValue(), otherHospital, 'Language selection preserves the unsaved hospital');
    assert.equal(await page.locator('#profile-new').inputValue(), 'Unsaved profile password', 'Language selection preserves the unsaved password');
    assert.equal(await page.locator('#profile-repeat').inputValue(), 'Unsaved profile password');
    const lines = await page.locator('.profile-access > *').evaluateAll(elements => elements.map(element => { const rect = element.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom }; }));
    assert.equal(lines.length, 3);
    assert.ok(lines[1].top > lines[0].bottom && lines[2].top > lines[1].bottom, 'Role label, access and administrator note occupy separate lines');
    assert.equal(await page.locator('dialog[open]').evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth), true, 'Profile fits the viewport');
    await page.locator('dialog[open]').evaluate(dialog => { dialog.scrollTop = 0; });
    await page.screenshot({ path: path.join(profileScreenshots, `${language}-${width === 390 ? 'mobile' : width === 768 ? 'tablet' : 'desktop'}.png`), fullPage: false });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#profile-language').selectOption('en');
  assert.equal(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('ehr.seenPatients.'))), false);
  const profileExit = page.locator('dialog [data-action="sign-out"]');
  page.once('dialog', prompt => prompt.dismiss());
  await profileExit.click();
  assert.equal(await page.locator('.profile-phrase textarea').inputValue(), 'Fictional note.', 'Cancelling sign-out preserves profile changes');
  page.once('dialog', prompt => prompt.accept());
  await profileExit.click();
  await page.locator('.signin-page').waitFor();
  assert.equal((await page.request.get(url + '/api/ehr/workspace')).status(), 401, 'Sign-out ends the previous account session');
  await checkFields(page);
  await choose(page, 'smart-id');
  await account(page, 'demo-siim');
  await challenge(page);
  await page.locator('[data-phone-confirm]').click();
  await signedIn(page, 'demo-siim');
  assert.ok(requests.at(-1).data.personalCode);
  assert.equal('userId' in requests.at(-1).data, false);
  assert.equal('password' in requests.at(-1).data, false);
  const exit = page.locator('.header-actions [data-action="sign-out"]');
  await page.evaluate(() => sessionStorage.setItem('ehr.noteDraft.test', JSON.stringify({ at: Date.now(), values: {} })));
  page.once('dialog', prompt => prompt.dismiss());
  await exit.click();
  assert.ok(await page.evaluate(() => sessionStorage.getItem('ehr.noteDraft.test')), 'Cancelling sign-out preserves a local draft');
  page.once('dialog', prompt => prompt.accept());
  await exit.press('Enter');
  await page.locator('.signin-page').waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem('ehr.noteDraft.test')), null, 'Signing out removes unsaved note drafts');
  await page.context().close();

  const mobile = await open();
  await choose(mobile, 'mobile-id');
  await account(mobile);
  await mobile.locator('#signin-phone').fill('+37255550000');
  await challenge(mobile);
  await mobile.locator('[data-phone-confirm]').click();
  await signedIn(mobile, 'demo-piret');
  await mobile.locator('.user-menu').click();
  assert.equal(await mobile.locator('#profile-theme').inputValue(), 'light', 'Signing out discards the unsaved theme');
  const profileColors = () => mobile.locator('dialog[open]').evaluate(dialog => {
    const style = getComputedStyle(dialog);
    return [style.backgroundColor, style.color];
  });
  const lightColors = await profileColors();
  await mobile.locator('#profile-theme').selectOption('dark');
  assert.notEqual(await mobile.locator('#profile-start-area').inputValue(), 'ward', 'Signing out discards unsaved defaults');
  assert.equal(await mobile.locator('.profile-phrase').count(), 0);
  await mobile.locator('#profile-start-area').selectOption('ward');
  await mobile.locator('#profile-ward').selectOption('ed');
  assert.equal(await mobile.locator('#profile-ward-mode').isVisible(), false);
  await mobile.locator('#profile-ward').selectOption('4a');
  await mobile.locator('#profile-ward-mode').selectOption('list');
  await mobile.locator('button[form="profile-form"]').click();
  await mobile.locator('#profile-form').waitFor({ state: 'hidden' });
  const scheme = page => page.locator('html').evaluate(root => getComputedStyle(root).colorScheme);
  assert.equal(await scheme(mobile), 'dark');
  await mobile.locator('.workarea-nav [data-care="ward"]').click();
  assert.equal(await mobile.locator('#ward-filter').inputValue(), '4a');
  await mobile.locator('#ward-filter').selectOption('4b');
  await mobile.locator('.user-menu').click();
  const darkColors = await profileColors();
  assert.notEqual(darkColors[0], lightColors[0], 'The dialog background changes with the theme');
  assert.notEqual(darkColors[1], lightColors[1], 'The dialog text changes with the theme');
  await mobile.locator('button[form="profile-form"]').click();
  await mobile.locator('#profile-form').waitFor({ state: 'hidden' });
  assert.equal(await mobile.locator('#ward-filter').inputValue(), '4b', 'Unchanged defaults keep a temporary ward selection');
  await mobile.reload();
  await mobile.locator('.workarea-nav [data-care="ward"][aria-current="page"]').waitFor();
  assert.equal(await mobile.locator('#ward-filter').inputValue(), '4a');
  await mobile.locator('[data-ward="list"][aria-pressed="true"]').waitFor();
  assert.equal(await scheme(mobile), 'dark', 'The saved theme survives a reload');
  await mobile.emulateMedia({ media: 'print' });
  assert.equal(await scheme(mobile), 'light');
  await mobile.emulateMedia({ media: 'screen' });
  assert.equal(await mobile.locator('[data-action="administration"]').count(), 0);
  assert.equal(requests.at(-1).data.phone, '+37255550000');
  assert.equal('password' in requests.at(-1).data, false);
  assert.equal('userId' in requests.at(-1).data, false);
  await mobile.setViewportSize({ width: 390, height: 844 });
  await mobile.locator('.header-actions [data-action="sign-out"]').click();
  await mobile.locator('.signin-page').waitFor();
  assert.equal(await scheme(mobile), 'light', 'The sign-in screen clears personal display preferences');
  await mobile.context().close();

  const password = await open('en', 1440, true);
  await account(password, 'demo-andres');
  await checkFields(password, methods.password);
  await password.locator('#signin-password').press('Enter');
  await signedIn(password, 'demo-andres');
  await password.locator('.user-menu').click();
  assert.equal(await password.locator('dialog .developer-tools').count(), 0);
  await password.locator('#profile-start-area').selectOption('ward');
  await password.locator('#profile-working-role').selectOption('nurse');
  await password.locator('#profile-language').selectOption('et');
  assert.equal(await password.locator('#profile-start-area').inputValue(), 'ward');
  assert.equal(await password.locator('#profile-working-role').inputValue(), 'nurse');
  await password.screenshot({ path: path.join(profileScreenshots, 'et-doctor.png') });
  await password.locator('dialog .close-button').click();
  await password.locator('.user-menu').click();
  for (const [key, value] of Object.entries({ patientScope: 'all', chartTab: 'lab', taskScope: 'ward', calendarRange: 'month', theme: 'dark', density: 'compact', textSize: 'large', messageDuration: 'brief' })) {
    await password.locator('#profile-' + key).selectOption(value);
  }
  await password.locator('#profile-teamBadges').uncheck();
  await password.locator('#profile-notices summary').click();
  await password.locator('[data-notice="longOutpatient"]').uncheck();
  await password.locator('#profile-phrases summary').click();
  await password.locator('[data-profile-add-phrase]').click();
  await password.locator('.profile-phrase input').fill('demo');
  await password.locator('.profile-phrase textarea').fill('Fictional <visit>.');
  const save = async () => {
    await password.locator('button[form="profile-form"]').click();
    await password.locator('#profile-form').waitFor({ state: 'hidden' });
  };
  await save();
  await password.reload();
  await password.locator('html[data-theme="dark"][data-density="compact"][data-text-size="large"]').waitFor();
  assert.equal(await password.locator('[data-patient-scope="all"]').getAttribute('aria-pressed'), 'true');
  await password.locator('#workspace [data-patient="DEMO-2048"]').first().click();
  await password.locator('.care-nav [data-care="lab"][aria-current="page"]').waitFor();
  await checkHeader(password, 'et');
  await password.locator('.workarea-nav [data-care="tasks"]').click();
  await password.locator('[data-task-scope="ward"][aria-pressed="true"]').waitFor();
  assert.equal(await password.locator('[data-pc-task="ward"]').inputValue(), 'Ward 4B');
  await password.locator('[data-task-scope="assigned"]').click();
  await password.locator('[data-case-settings]').click();
  assert.equal(await password.locator('[data-notice="longOutpatient"]').isChecked(), false);
  await password.locator('dialog .close-button').click();
  await password.locator('.workarea-nav [data-care="schedule"]').click();
  await password.locator('[data-scheduling-prefix="outpatient"] [data-scheduling-view="month"][aria-pressed="true"]').waitFor();
  await password.locator('.user-menu').click();
  assert.equal(await password.locator('#profile-teamBadges').isChecked(), false);
  assert.equal(await password.locator('#profile-theme').inputValue(), 'dark');
  await password.locator('#profile-theme').selectOption('light');
  await password.locator('#profile-phrases summary').click();
  assert.equal(await password.locator('.profile-phrase textarea').inputValue(), 'Fictional <visit>.');
  await password.locator('.profile-phrase textarea').fill('Updated fictional visit.');
  await save();
  assert.equal(await scheme(password), 'light');
  await password.locator('.user-menu').click();
  await password.locator('#profile-phrases summary').click();
  assert.equal(await password.locator('.profile-phrase textarea').inputValue(), 'Updated fictional visit.');
  await password.setViewportSize({ width: 390, height: 844 });
  assert.ok(await password.locator('dialog[open]').evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth));
  await password.setViewportSize({ width: 1440, height: 1000 });
  password.once('dialog', dialog => dialog.accept());
  await password.locator('[data-profile-delete-phrase]').click();
  await save();
  assert.deepEqual((await (await password.request.get(url + '/api/ehr/workspace')).json()).currentUser.phrases, []);
  await password.locator('[data-action="administration"]').click();
  await openAdminView(password, 'settings');
  assert.equal(await password.locator('.developer-tools summary').innerText(), 'Arendaja tööriistad');
  await password.locator('.developer-tools summary').click();
  await password.locator('[data-action="reset"]').click();
  await password.locator('#reset-reason').waitFor();
  await password.locator('dialog .close-button').click();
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
    assert.match(await phone.locator('#signin-submit').textContent(), language === 'et' ? /Logi sisse kasutajana Piret Nõmm/ : /Sign in as Piret Nõmm/);
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await phone.screenshot({ path: path.join(screenshots, language + '-mobile-id.png'), fullPage: true });
    await phone.context().close();
  }
  assert.deepEqual(errors, [], 'No browser script errors during sign-in');
  console.log('EHR login: sign-in methods, challenge reset, revoked certificate, sign-out and account change, profile dropdown and drafts, stacked access, OTP and English/Estonian desktop/mobile layouts passed.');
});
