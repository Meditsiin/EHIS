import assert from 'node:assert/strict';
import { createTestSite, removeTestSite } from './test-site.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
const root = fileURLToPath(new URL('../', import.meta.url));
const dir = await createTestSite(path.join(tmpdir(), 'ehr-unit-switch-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: root, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(dir, 'ehr') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let output = '', browser;
server.stderr.on('data', data => output += data);
try {
 const url = await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error(output || 'Startup timeout')), 15000); server.stdout.on('data', data => { output += data; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match && Number(match[1])) { clearTimeout(timer); resolve(match[0]); } }); server.on('error', reject); });
 browser = await chromium.launch({ channel: 'msedge', headless: true });
 const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(7000);
 await page.goto(url + '/'); await page.locator('.signin-accounts [data-user="demo-toomas"]').click(); await page.locator('#signin-submit').click(); await page.locator('.user-menu').waitFor();
 await page.locator('.workarea-nav [data-care="ward"]').click();
 await page.locator('[data-action="choose-unit"]').click();
 await page.locator('#unit-ward').selectOption('hospice');
 page.once('dialog', prompt => prompt.accept());
 await page.locator('[data-action="apply-unit"]').click();
 await page.locator('#unit-form').waitFor({ state: 'detached' });
 await page.locator('.workarea-nav [data-care="ward"][aria-current="page"]').waitFor();
 assert.match(await page.locator('main').innerText(), /Hospice|Hospiits/i);
 console.log('Switching the emergency workspace to hospice opens its ward.');
} finally { await browser?.close(); if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; } await removeTestSite(dir); }
