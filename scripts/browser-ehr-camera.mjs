// The only simulated component is the camera. Decode actual fictional EHIS labels in Edge.
import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { clickChartControl, findPatient } from './browser-ehr-controls.mjs';
import { barcodeSvg } from '../ehr/barcode.js';
import { register } from '../ehr/medication-chart.js';

await withEhrBrowser(async ({ browser, url }) => {
  for (const language of ['en', 'et']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 980 }, timezoneId: 'Europe/Tallinn', hasTouch: true });
    const errors = [];
    page.on('pageerror', error => { console.error(error.message); errors.push(error.message); });
    page.setDefaultTimeout(30000);
    await page.addInitScript(lang => {
      localStorage.setItem('ehis.language', lang);
      window.tracks = [];
      navigator.mediaDevices.getUserMedia = async constraints => {
        if (constraints.audio || constraints.video.facingMode.ideal !== 'environment') throw Error('Unexpected camera request');
        if (window.deny) throw new DOMException('Denied', 'NotAllowedError');
        const canvas = document.createElement('canvas');
        canvas.width = 960;
        canvas.height = 540;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = window.color || '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        if (window.label) {
          const image = new Image();
          image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(window.label);
          await image.decode();
          ctx.drawImage(image, (960 - image.width) / 2, (540 - image.height) / 2);
        }
        const stream = canvas.captureStream(10);
        window.tracks.push(...stream.getTracks());
        if (window.delay) await new Promise(resolve => { window.release = resolve; });
        return stream;
      };
    }, language);
    const response = await page.goto(url);
    assert.match(response.headers()['permissions-policy'], /camera=\(self\)/);
    const click = selector => page.locator(selector).click();
    const modal = page.locator('.camera-dialog');
    const stopped = async () => {
      await modal.waitFor({ state: 'detached' });
      await page.waitForFunction(() => window.tracks.every(track => track.readyState === 'ended'));
    };
    const close = async () => {
      await click('#detail-dialog .close-button');
      // A changed entry warns once; closing again discards it.
      if (await page.locator('#detail-dialog[open]').count()) await click('#detail-dialog .close-button');
      await page.locator('#detail-dialog[open]').waitFor({ state: 'detached' });
    };
    const fit = async selector => assert.ok(await page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth + 1), selector);
    const scan = async (id, code) => {
      await page.evaluate(svg => { window.label = svg; }, barcodeSvg(code, { height: 96, module: 3 }));
      await click('#' + id + ' + [data-scan-camera]');
      await stopped();
      assert.equal(await page.inputValue('#' + id), code);
    };
    await click('.signin-accounts [data-user="demo-jaana"]');
    await click('#signin-submit');
    await page.locator('.user-menu').waitFor();
    await click('.workarea-nav [data-care="patients"]');
    await findPatient(page, 'DEMO-2051');
    if (await page.locator('#access-form').count()) {
      await page.locator('[name="access-reason"][value="treatment"]').check();
      await click('button[form="access-form"]');
    }
    await click('.care-nav [data-care="medications"]');
    await click('[data-med-view="day"]');
    await click('[data-dose-med="leo-atorvastatin"][data-dose$="T22:00"]');
    assert.equal(await page.evaluate(() => window.tracks.length), 0);
    await page.fill('#dose-wristband', 'DEMO-2051');
    await page.evaluate(() => { window.deny = true; });
    await click('#dose-wristband + button');
    await modal.getByText(language === 'et' ? /keelatud/ : /denied/).waitFor();
    await page.keyboard.press('Escape');
    await stopped();
    assert.equal(await page.inputValue('#dose-wristband'), 'DEMO-2051');
    await page.evaluate(() => { window.deny = false; window.delay = true; });
    await click('#dose-wristband + button');
    await page.waitForFunction(() => window.release);
    await click('.camera-dialog .close-button');
    await page.evaluate(() => { window.delay = false; window.release(); });
    await stopped();
    // Nothing to decode. Closing the preview must leave the existing value alone.
    await click('#dose-wristband + button');
    await modal.getByText(language === 'et' ? /eelvaate keskel/ : /Center one barcode/).waitFor();
    await page.keyboard.press('Escape');
    await stopped();
    assert.equal(await page.inputValue('#dose-wristband'), 'DEMO-2051');
    await scan('dose-scan', '0000000000000');
    await page.locator('#dose-scan-result.mc-bad').waitFor();
    await page.fill('#dose-scan', '');
    await scan('dose-wristband', 'DEMO-2048');
    const refused = page.waitForResponse(r => r.url().endsWith('/api/ehr/doses') && r.request().method() === 'POST');
    await click('button[form="dose-form"]');
    assert.equal((await refused).status(), 409);
    await page.locator('#dose-error').waitFor({ state: 'visible' });
    for (const [width, height] of [[1440, 980], [820, 1024], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await fit('#detail-dialog');
      await scan('dose-wristband', 'DEMO-2051');
      assert.ok(await page.locator('#dose-error').isHidden());
      await scan('dose-scan', register.atorvastatin.gtin.Oral);
      await page.locator('#dose-scan-result.mc-ok').waitFor();
      assert.equal(await page.inputValue('#dose-wristband'), 'DEMO-2051');
      console.log(language, width, 'wristband and package scans passed');
    }
    await close();
    await click('.care-nav [data-care="chart"]');
    await clickChartControl(page.locator('[data-pc-body]'));
    await page.locator('[data-pc-body-svg]').click({ position: { x: 70, y: 170 } });
    await page.selectOption('#pc-mark-kind', 'Wound');
    const mark = page.locator('[data-ix-body-mark]').nth(await page.locator('[data-ix-body-mark]').count());
    await click('button[form="pc-body-form"]');
    await mark.waitFor();
    const id = await mark.getAttribute('data-ix-body-mark');
    await mark.click();
    await page.fill('#ix-title', 'Demo ' + language);
    for (const [width, height, color] of [[390, 844, '#467'], [820, 1024, '#842'], [1440, 980, '#389']]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(color => { window.label = ''; window.color = color; }, color);
      await click('#ix-camera');
      await modal.locator('video').waitFor();
      await fit('.camera-dialog');
      const old = await page.locator('#ix-photo').getAttribute('src');
      await click('.camera-dialog .primary-button');
      await stopped();
      await page.locator('#ix-photo').waitFor();
      await fit('#detail-dialog');
      assert.notEqual(await page.locator('#ix-photo').getAttribute('src'), old);
      assert.equal(await page.inputValue('#ix-title'), 'Demo ' + language);
      assert.equal(await page.inputValue('#ix-category'), 'Clinical photo');
    }
    const preview = await page.locator('#ix-photo').getAttribute('src');
    assert.match(preview, /^data:image\/jpeg;base64,/);
    await click('#ix-camera');
    await modal.locator('video').waitFor();
    await page.keyboard.press('Escape');
    await stopped();
    assert.equal(await page.locator('#ix-photo').getAttribute('src'), preview);
    const saved = page.waitForResponse(r => r.url().endsWith('/api/ehr/attachments') && r.request().method() === 'POST');
    await click('button[form="ix-attach-form"]');
    const result = await saved;
    assert.equal(result.status(), 200);
    const attachment = result.request().postDataJSON();
    assert.equal(attachment.bodyMarkId, id);
    assert.equal(attachment.patientId, 'DEMO-2051');
    assert.equal(attachment.mime, 'image/jpeg');
    assert.equal(attachment.data, preview.split(',')[1]);
    await page.locator('#ix-attach-form').waitFor({ state: 'detached' });
    await click('.care-nav [data-care="exchange"]');
    await click('[data-ix-attach]');
    await click('#ix-camera');
    await click('.camera-dialog .primary-button');
    await stopped();
    await click('#ix-remove-photo');
    assert.ok(await page.locator('#ix-file').isVisible());
    assert.equal(await page.locator('#ix-photo').getAttribute('src'), null);
    await click('#ix-camera');
    await modal.locator('video').waitFor();
    await page.evaluate(() => document.getElementById('detail-dialog').close());
    await stopped();
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = undefined; });
    await click('[data-ix-attach]');
    assert.equal(await page.locator('#ix-camera').count(), 0);
    assert.ok(await page.locator('#ix-file').isVisible());
    await close();
    await click('.care-nav [data-care="medications"]');
    await click('[data-med-view="day"]');
    await click('[data-dose-med="leo-atorvastatin"][data-dose$="T22:00"]');
    assert.equal(await page.locator('[data-scan-camera]').count(), 0);
    await page.fill('#dose-scan', register.atorvastatin.gtin.Oral);
    await page.locator('#dose-scan-result.mc-ok').waitFor();
    assert.deepEqual(errors, []);
    console.log(language, 'photo capture, retake, cancellation, wound attachment and cleanup passed');
    await page.close();
  }
});
