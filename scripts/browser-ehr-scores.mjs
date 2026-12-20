// Run against an isolated chart. Exercise the same editor in both languages and both screen sizes.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { revealChartControl, openAdminView, clickChartControl } from './browser-ehr-controls.mjs';

const directory = await createTestSite(path.join(tmpdir(), 'ehr-scores-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { env: { ...process.env, EHR_DB_PATH: path.join(directory, 'ehr'), EHR_SIMULATION: '1' }, windowsHide: true });
let browser, page;
try {
  const url = await new Promise((resolve, reject) => {
    server.stdout.on('data', chunk => { const match = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/); if (match) resolve(match[0]); });
    server.stderr.on('data', chunk => process.stderr.write(chunk));
    server.once('exit', () => reject(new Error('Server exited')));
  });
  browser = await chromium.launch({ channel: 'msedge' });
  for (const language of ['et', 'en']) {
    const mobile = language === 'en', errors = [];
    page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 980 } });
    page.setDefaultTimeout(7500);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    await page.goto(url);
    const el = selector => page.locator(selector);
    const click = selector => el(selector).click();
    const workspace = async () => (await page.request.get(url + '/api/ehr/workspace')).json();
    async function navigate(selector) {
      await el('.user-menu').waitFor();
      if (!await el(selector).isVisible()) await click('[data-action="open-sidebar"]');
      await click(selector);
    }
    await click('.signin-accounts [data-user="demo-andres"]');
    await click('#signin-submit');
    await navigate('[data-action="administration"]');
    await openAdminView(page, 'settings');
    if (!mobile) {
      await click('[data-pc-edit-score=""]');
      await el('#pc-def-label').fill('Sample lab score');
      await el('#pc-def-short').fill('SampleLab');
      await click('[data-editor="advanced"]');
      await click('[data-editor="number"]');
      await el('.score-field [data-key="binding"]').selectOption('lab:bilirubin');
      assert.equal(await el('.score-field [data-key="unit"]').inputValue(), 'µmol/L');
      await el('#pc-def-formula').fill('round(i1 / 5)');
      await click('[data-editor="test"]');
      await click('#pc-def-test summary');
      await click('[data-editor="sample"]');
      assert.equal(await el('#pc-def-preview').innerText(), '9');
      await click('[data-editor="draft"]');
      await el('#pc-score-def').waitFor({ state: 'hidden' });
      const config = (await workspace()).patientCase.scores;
      assert.equal(config.custom.length, 0);
      await click('[data-pc-edit-score="' + config.drafts[0].id + '"]');
      await click('button[form="pc-score-def"]');
      await el('#pc-score-def').waitFor({ state: 'hidden' });
      await click('[data-copy="bmi"]');
      assert.equal(await el('#pc-def-label').inputValue(), '');
      assert.match(await el('#pc-def-formula').inputValue(), /weight/);
      await page.keyboard.press('Escape');
    }
    const edit = '[data-pc-edit-score="meldna"]';
    await click(edit);
    await click('[data-editor="test"]');
    await click('#pc-def-test summary');
    await click('[data-editor="sample"]');
    await el('#pc-item-dialysis').selectOption('0');
    assert.equal(await el('#pc-def-preview').innerText(), '24');
    await el('#pc-item-dialysis').selectOption('1');
    assert.equal(await el('#pc-def-preview').innerText(), '32');
    assert.ok(await el('#pc-score-def').evaluate(form => form.scrollWidth <= form.clientWidth + 2));
    await click('[data-editor="test"]');
    const label = 'MELD-Na ' + language;
    await el('#pc-def-label').fill(label);
    await click('[data-editor="draft"]');
    await el('#pc-score-def').waitFor({ state: 'hidden' });
    assert.equal((await workspace()).patientCase.scores.drafts[0].definition.label, label);
    await click(edit);
    assert.equal(await el('#pc-def-label').inputValue(), label);
    await click('button[form="pc-score-def"]');
    await el('#pc-score-def').waitFor({ state: 'hidden' });
    assert.equal((await workspace()).patientCase.scores.drafts.length, 0);
    await navigate('.workarea-nav [data-care="patients"]');
    await clickChartControl(el('[data-patient-scope="all"]'));
    await el('[data-patient="DEMO-2048"]').first().click();
    const customId = (await workspace()).patientCase.scores.custom.find(item => item.short === 'SampleLab').id;
    for (const id of ['childpugh', 'meldna', customId]) {
      const scores = el('[data-pc-scores]').first();
      await revealChartControl(scores, () => {});
      await scores.click();
      await click('[data-pc-score="' + id + '"]');
      if (id === 'meldna') assert.equal(await el('#dialog-title').innerText(), label);
      for (const input of await el('#pc-score-form select[data-pc-item]').all()) await input.selectOption('0');
      const expected = { childpugh: /6/, meldna: /9/, [customId]: /5/ };
      assert.match(await el('#pc-score-result').innerText(), expected[id]);
      await click('button[form="pc-score-form"]');
      await el('#pc-score-form').waitFor({ state: 'hidden' });
      // Saving shows the result with its trend; close it to return to the chart.
      await click('#detail-dialog .close-button');
    }
    assert.deepEqual(errors, []);
    console.log(language, 'draft, sandbox, publication and chart entry passed');
    await page.close();
  }
} catch (error) {
  console.error((await page?.locator('dialog[open]').allInnerTexts())?.join(' ').slice(-750));
  throw error;
} finally {
  await browser?.close();
  if (server.exitCode === null) { server.kill(); await once(server, 'exit'); }
  await removeTestSite(directory);
}
