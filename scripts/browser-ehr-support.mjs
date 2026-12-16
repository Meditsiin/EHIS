import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  for (const language of ['et', 'en']) {
    for (const [role, patient] of [['registrar', 'DEMO-2062'], ['assistant', 'DEMO-2048'], ['billing', 'DEMO-2051']]) {
      const page = await browser.newPage({ timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 960 } });
      page.setDefaultTimeout(30000);
      const errors = [];
      page.on('pageerror', error => { errors.push(error.message); console.log(error.stack); });
      page.on('response', r => { if (r.status() >= 400) console.log(r.url(), r.status()); });
      const ui = selector => page.locator(selector).first();
      const click = selector => ui(selector).click();
      try {
        await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
        await page.goto(url);
        await click(`.signin-accounts [data-user="demo-${role}"]`);
        await click('#signin-submit');
        await ui('#support-query').waitFor();
        if (role === 'registrar') await ui('#support-query').fill('99000002062');
        await click(`[data-support-id="${patient}"]`);
        await ui('.support-work-items h2').waitFor();
        assert.equal(await page.locator('.care-nav, .header-patient, [data-vitals]').count(), 0);
        console.log(role, language, await ui('.support-work-items h2').innerText());
        for (const width of [1440, 820, 390]) {
          await page.setViewportSize({ width, height: 960 });
          const content = await page.evaluate(() => document.documentElement.scrollWidth);
          assert.ok(content <= width + 1, JSON.stringify({ width, content }));
        }
        if (role === 'registrar') {
          await click('[data-support-contact]');
          await ui('#support-contact [name="phone"]').fill(language === 'et' ? '+000 5550 0399' : '+000 5550 0398');
          await click('button[form="support-contact"]');
          await ui('#support-contact').waitFor({ state: 'detached' });
          const appointment = await ui('[data-op-move]').getAttribute('data-op-move');
          await click('[data-op-move]');
          await click('[data-op-next-free]');
          const moved = page.waitForResponse(response => response.url().endsWith('/appointments/' + appointment + '/move'));
          await click('button[form="op-move-form"]');
          assert.equal((await moved).status(), 200);
          await ui('#op-move-form').waitFor({ state: 'detached' });
          assert.equal(await ui('[data-op-move]').getAttribute('data-op-move'), appointment);
          await click('[data-support-book]');
          await ui('#op-book-form').waitFor();
        } else if (role === 'assistant') {
          await click('[data-transport-calendar]');
          await ui('#transport-mode').selectOption('Wheelchair');
          await ui('#transport-to').fill('SIM15 ' + language);
          await ui('#transport-attendant').check();
          await click('button[form="transport-form"]');
          const card = page.locator('.support-work-items .work-task').filter({ hasText: 'SIM15 ' + language });
          await card.waitFor();
          assert.match(await card.innerText(), language === 'et' ? /Hapnikku ei vaja/ : /No oxygen required/);
          const move = card.locator('[data-transport-move]');
          if (language === 'et') assert.equal((await move.innerText()).trim(), 'Muuda transpordi aega');
          const tripId = await move.getAttribute('data-transport-move');
          await move.click();
          await ui('#transport-move-time').fill('04.12.2026 12:45');
          await click('button[form="transport-move-form"]');
          await ui('#transport-move-form').waitFor({ state: 'detached' });
          assert.equal(await move.getAttribute('data-transport-move'), tripId);
          assert.match(await card.innerText(), /12:45/);
          await card.locator('[data-transport-return]').click();
          assert.equal(await ui('#transport-from').inputValue(), 'SIM15 ' + language);
          assert.equal(await ui('#transport-attendant').isChecked(), true);
          assert.equal(await ui('#transport-oxygen').isChecked(), false);
        } else {
          await click('[data-bil-debt]');
          await ui('#bil-services').waitFor();
          assert.equal(await page.locator('[data-bil-row]').count() > 0, true);
          assert.match(await ui('#bil-services').innerText(), /35[.,]00/);
          if (await page.locator('#bil-filter').count()) {
            await ui('#bil-filter').fill('2009');
            assert.ok(await page.locator('.bil-rows tbody tr:visible').count());
          }
          await click('#bil-services [data-bil-invoice]');
          await ui('#bil-payer').waitFor({ state: 'attached' });
        }
        assert.deepEqual(errors, []);
      } catch (error) {
        console.log((await ui('body').innerText()).slice(-800));
        throw error;
      } finally { await page.close(); }
    }
  }
}, { startupTimeout: 120000 });
