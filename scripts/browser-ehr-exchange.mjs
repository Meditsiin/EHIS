import assert from 'node:assert/strict';
import { withPartner } from './browser-ehr-partner-fixture.mjs';

await withPartner(async ({ page, url, local }) => {
  const panel = page.locator('.exchange-monitor');
  const action = name => page.locator(`[data-incident-action="${name}"]`);
  async function open() {
    await page.goto(url + '/');
    await page.locator('[data-ops-module=system]').click();
    await page.locator('[data-ops-tab=exchange]').click();
    await panel.getByText('Fictional Hospital C', { exact: true }).first().waitFor();
  }
  async function decide(name, reference) {
    await action(name).click();
    const form = page.locator('#hospital-decision');
    if (name === 'notify') assert.match(await form.locator('textarea').inputValue(), /Fictional Hospital C/);
    await form.locator('[name=reference]').fill(reference);
    await page.locator('[type=submit][form=hospital-decision]').click();
    await form.waitFor({ state: 'detached' });
    await panel.getByText(reference, { exact: false }).first().waitFor();
  }
  await open();
  await decide('quarantine', 'TRAINING-01');
  assert.equal(await action('clearance').count(), 0);
  assert.ok((await local('/ops/status')).alerts.some(alert => alert.kind === 'hospitalIsolation'));
  await decide('notify', 'NOTICE-1');
  await decide('acknowledge', 'RECEIPT-1');
  await decide('review', 'CLINICAL-1');
  await decide('dismiss', 'INVESTIGATION-1');
  await action('clearance').waitFor();
  await page.evaluate(() => localStorage.setItem('ehis.language', 'et'));
  await open();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await action('clearance').innerText(), 'Taasta andmevahetus');
  assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  await decide('clearance', 'RESUME-1');
  assert.equal((await local('/admin/hospital-incidents')).peers[0].quarantined, false);
  console.log('Hospital exchange UI passed isolation, notification, review and false-alarm clearance in English and Estonian.');
});
