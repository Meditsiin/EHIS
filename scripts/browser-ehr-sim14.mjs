// SIM14 cross-workflow regressions on an isolated fixed-clock site.
import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  const errors = [];
  async function signIn(id, language) {
    const page = await browser.newPage({ timezoneId: 'Europe/Tallinn' });
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    await page.goto(url);
    await page.locator('.signin-accounts [data-user="' + id + '"]').click();
    await page.locator('#signin-submit').click();
    await page.locator('.user-menu').waitFor();
    return page;
  }
  async function sidebar(page) {
    const toggle = page.locator('[data-action="open-sidebar"]');
    if (await toggle.isVisible()) await toggle.click();
  }
  const workspace = async page => (await page.request.get(url + '/api/ehr/workspace')).json();
  const sender = await signIn('demo-andres', 'en');
  for (const language of ['en', 'et']) {
    const page = await signIn('demo-jaana', language);
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await sidebar(page);
      await page.locator('.workarea-nav [data-care="teamwork"]').click();
      await page.locator('[data-tw-message-new]').first().click();
      await page.locator('#tw-text').fill('Fictional unsaved text');
      await page.keyboard.press('Escape');
      await page.locator('dialog .dialog-error:visible').first().waitFor();
      assert.equal(await page.locator('#tw-text').inputValue(), 'Fictional unsaved text');
      await page.keyboard.press('Escape');
      await page.locator('#tw-message-form').waitFor({ state: 'detached' });
      const sent = await sender.request.post(url + '/api/ehr/teamwork/messages', {
        headers: { 'X-Demo-Role': 'clinician' },
        data: { patientId: 'DEMO-2048', recipientId: 'demo-jaana', text: 'Fictional urgent review', urgent: true },
      });
      assert.equal(sent.status(), 200);
      const message = (await sent.json()).teamwork.messages.at(-1);
      await page.reload();
      await page.locator('.user-menu').waitFor();
      await sidebar(page);
      await page.locator('.workarea-nav [data-care="teamwork"]').click();
      const read = page.waitForResponse(response => response.url().endsWith('/messages/' + message.id + '/read'));
      await page.locator('[data-tw-open="' + message.id + '"]').click();
      assert.equal((await read).status(), 200);
      await page.locator('dialog[open]:not([aria-busy])').waitFor();
      assert.match(await page.locator('dialog').innerText(), /Fictional urgent review/);
      assert.ok((await workspace(sender)).teamwork.messages.at(-1).readAt);
      assert.ok(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await page.keyboard.press('Escape');
      console.log(language, width, 'message draft protected, urgent message read on opening');
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const ward of ['nicu', '4b']) {
      await sidebar(page);
      if (language === 'et' && ward === '4b') {
        await page.locator('.workarea-nav [data-care="ward"]').click();
        const ended = page.waitForResponse(response => response.url().endsWith('/session/cover'));
        await page.locator('#ward-filter').selectOption(ward, { force: true });
        assert.equal((await ended).status(), 200);
        assert.equal((await workspace(page)).currentUser.wardCover?.wardId, undefined);
        continue;
      }
      await page.locator('[data-action="choose-unit"]').click();
      await page.locator('#unit-ward').selectOption(ward);
      if (ward === 'nicu') page.once('dialog', prompt => prompt.accept());
      await page.locator('[data-action="apply-unit"]').click();
      await page.locator('#unit-form').waitFor({ state: 'detached' });
      assert.equal((await workspace(page)).currentUser.wardCover?.wardId, ward === 'nicu' ? ward : undefined);
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
});
