// Visual Markdown editing through a real note, using only a disposable database.
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { demoPassword } from '../server/ehr-security.mjs';
import { translate } from '../ehr/i18n.js';
import { clickChartControl } from './browser-ehr-controls.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  await mkdir(new URL('../artifacts/', import.meta.url), { recursive: true });
  const errors = [];
  for (const language of ['en', 'et']) {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
    const workspace = async () => (await (await page.request.get(url + '/api/ehr/workspace')).json());
    const chart = async () => {
      await page.locator('.workarea-nav [data-care="patients"]').click();
      await clickChartControl(page.locator('[data-patient-scope="all"]'));
      await page.locator('[data-patient="DEMO-2048"]').first().click();
    };
    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), language);
    await chart();
    await page.locator('[data-action="new-document"]').first().click();
    await page.locator('#note-form').waitFor();
    assert.equal(await page.getByRole('dialog').getByRole('heading', { name: translate(language, 'New entry'), exact: true }).count(), 1);
    const host = page.locator('.rich-text-editor:has(#note-body)'), surface = host.locator('.rich-text-surface');
    const source = page.locator('#note-body');
    const set = value => source.evaluate((node, value) => { node.value = value; }, value);
    const selectBlock = async (index, endIndex = index) => {
      await surface.evaluate((node, [first, last]) => {
        const range = document.createRange(); range.setStartBefore(node.children[first]); range.setEndAfter(node.children[last]);
        node.focus(); const selection = document.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      }, [index, endIndex]);
    };
    await set('');
    await host.locator('[data-rich-block]').selectOption('h2');
    assert.equal(await source.inputValue(), '', 'An empty visual heading remains empty');
    await page.locator('button[form="note-form"]').click();
    assert.equal(await source.evaluate(node => node.checkValidity()), false);
    assert.equal(await surface.evaluate(node => document.activeElement === node), true, 'Required validation focuses the visible editor');

    await set('Assessment\n\nPatient improved\n\nFirst item\n\nSecond item');
    await selectBlock(0);
    await host.locator('[data-rich-block]').selectOption('h2');
    await selectBlock(1);
    await host.locator('[data-rich-command="bold"]').click();
    await surface.press('Control+i');
    await selectBlock(2, 3);
    await host.locator('[data-rich-command="insertUnorderedList"]').click();
    assert.equal(await surface.locator('h2').count(), 1);
    assert.equal(await surface.locator('ul li').count(), 2);
    assert.match(await source.inputValue(), /\*{3}Patient improved\*{3}/);

    await surface.evaluate(node => { node.innerHTML = '<ul><li><p>Parent</p><p>Second</p><ul><li>Nested</li></ul></li></ul>'; node.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await source.inputValue(), '- Parent\n- Second\n- Nested', 'Nested and multi-paragraph list content flattens without losing text');
    const raw = '# First level\n\n#### Fourth level\n\n- Bullet\n\n1. Number\n\nRaw <img src=x onerror=alert(1)> [link](https://example.test)';
    await set(raw);
    assert.equal(await surface.locator('h1,h4').count(), 2);
    for (const level of ['h1', 'h4']) {
      await surface.locator(level).evaluate(node => { const range = document.createRange(); range.selectNodeContents(node); node.closest('[contenteditable]').focus(); const selection = document.getSelection(); selection.removeAllRanges(); selection.addRange(range); });
      await page.waitForFunction(level => document.querySelector('.rich-text-editor:has(#note-body) [data-rich-block]').value === level, level);
      assert.ok(await host.locator('[data-rich-block] option:checked').innerText(), 'Source heading always has a visible style name');
    }
    assert.equal(await surface.locator('img,a,script').count(), 0, 'HTML and links are literal text');
    await host.locator('[data-rich-mode="markdown"]').click();
    assert.match(await source.inputValue(), /^# First level/);
    assert.match(await source.inputValue(), /#### Fourth level/);
    await source.fill(raw);
    await host.locator('[data-rich-mode="visual"]').click();
    await surface.evaluate(node => {
      node.focus(); const range = document.createRange(); range.selectNodeContents(node); range.collapse(false);
      const selection = document.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      const data = new DataTransfer(); data.setData('text/html', '<img src=x onerror=alert(1)>'); data.setData('text/plain', '**literal**\n+ item\n1. ordinary');
      node.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    });
    assert.equal(await surface.locator('img,a,script').count(), 0, 'Paste accepts plain text only');
    assert.match(await source.inputValue(), /\\\*\\\*literal\\\*\\\*/);
    assert.match(await source.inputValue(), /\\\+ item/);

    await source.evaluate(node => { node.maxLength = 8; node.value = ''; });
    await surface.fill('abcdefgh');
    await surface.press('Control+a');
    await host.locator('[data-rich-command="bold"]').click();
    await page.locator('button[form="note-form"]').click();
    assert.equal(await source.evaluate(node => node.checkValidity()), false, 'Formatting counts towards the Markdown storage limit');
    assert.equal(await host.locator('.rich-text-error').isVisible(), true);
    await host.locator('[data-rich-mode="markdown"]').click();
    await source.evaluate(node => { node.value = '0123456789'; });
    await page.locator('button[form="note-form"]').click();
    assert.equal(await source.evaluate(node => document.activeElement === node), true, 'Source validation focuses the textarea');

    const final = `## Assessment\n\n**Improved** and *comfortable* (${language}).\n\n- Mobilising\n- Eating\n\n1. Review tomorrow\n2. Repeat tests\n\nLiteral <img src=x onerror=alert(1)>`;
    await source.evaluate((node, value) => { node.maxLength = 20000; node.value = value; node.focus(); }, final);
    await host.locator('[data-rich-mode="visual"]').click();
    assert.equal(await surface.locator('h2,strong,em,ul,ol').count(), 5);
    assert.equal(await host.locator('.char-count').innerText(), `${final.length} / 20000`, 'Programmatic updates refresh the storage-length counter');
    await page.locator('#note-form').evaluate(form => {
      const label = document.createElement('label'); label.textContent = 'Compact field';
      const area = document.createElement('textarea'); area.id = 'rich-test-small'; area.rows = 2; area.dataset.richText = ''; label.append(area); form.append(label);
      const readOnly = document.createElement('textarea'); readOnly.id = 'rich-test-readonly'; readOnly.dataset.richText = ''; readOnly.readOnly = true; form.append(readOnly);
    });
    const small = page.locator('.rich-text-editor:has(#rich-test-small) .rich-text-surface');
    await small.waitFor();
    assert.equal(await small.getAttribute('aria-label'), 'Compact field');
    assert.ok((await small.boundingBox()).height < (await surface.boundingBox()).height / 2, 'The visual editor respects small textarea rows');
    assert.equal(await page.locator('#rich-test-readonly').evaluate(node => Boolean(node.closest('.rich-text-editor'))), false);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    await page.screenshot({ path: fileURLToPath(new URL(`../artifacts/ehr-rich-text-${language}-mobile.png`, import.meta.url)), animations: 'disabled' });
    await page.setViewportSize({ width: 1440, height: 1000 });

    let release;
    const wait = new Promise(resolve => { release = resolve; });
    await page.route('**/api/ehr/notes', async route => { await wait; await route.continue(); });
    await page.locator('button[form="note-form"]').click();
    await page.waitForFunction(() => document.querySelector('.rich-text-editor:has(#note-body) .rich-text-surface').contentEditable === 'false');
    release();
    await page.locator('#note-form').waitFor({ state: 'hidden' });
    await page.unroute('**/api/ehr/notes');
    const note = (await workspace()).records.find(record => record.patient.id === 'DEMO-2048').notes.find(note => note.body === final);
    assert.ok(note, 'Only canonical Markdown is saved');
    await page.reload();
    await page.locator('.user-menu').waitFor();
    await chart();
    const toggle = page.locator(`[data-timeline-toggle="note-${note.id}"]`);
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    await page.locator(`[data-care-event="note-${note.id}"]`).click();
    await page.locator('.note-source-body').waitFor();
    assert.equal(await page.locator('.note-source-body h2').count(), 1);
    assert.equal(await page.locator('.note-source-body ul li,.note-source-body ol li').count(), 4);
    assert.equal(await page.locator('.note-source-body img').count(), 0);
    await page.locator(`[data-edit-note="${note.id}"]`).click();
    assert.equal(await source.inputValue(), final, 'Revising restores the same Markdown');
    assert.equal(await surface.locator('h2,strong,em,ul,ol').count(), 5);
    await page.getByRole('dialog').locator('.dialog-footer [data-action="close-dialog"]').click();
    await context.close();
    process.stdout.write(language + ': visual/source formatting, safe paste, lists/headings, constraints, programmatic updates, disabled saving and persisted note/mobile PASS\n');
  }
  assert.deepEqual(errors, [], 'No script or console errors');
});
