// AI assistant in the browser: note formatting with undo, the chart summary and diagnosis suggestions.
// The AI answers are stubbed, so the check needs no AI service.
import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { createAi } from '../server/ehr-ai.mjs';
import { clickChartControl, openAdminView } from './browser-ehr-controls.mjs';

const directory = await createTestSite(path.join(tmpdir(), 'ehr-ai-browser-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr'), EHR_OPENAI_ADMIN_KEY: '', OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '' },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '', browser;
server.stderr.on('data', chunk => { output += chunk; });
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 120000);
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('error', error => { clearTimeout(timer); reject(error); });
  });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1400, height: 1000 } });
  await context.addInitScript(() => {
    if (!localStorage.getItem('ehis.language')) localStorage.setItem('ehis.language', 'et');
  });
  const page = await context.newPage(), errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  let holdChat = null, failNextChat = false, holdSummary = null, savedSummary = { text: null };
  await page.route('**/api/ehr/ai/**', async route => {
    const kind = new URL(route.request().url()).pathname.split('/').at(-1);
    requests.push({ kind, body: route.request().postDataJSON() });
    const answers = {
      'discharge-section': {
        text: 'Improving after ERCP.', createdAt: '2026-12-04T08:30:00Z',
        statements: [{ text: 'Improving after ERCP.', sources: [1] }],
        sources: { 1: { label: 'Morning review', fields: { body: 'Improving after ERCP.' } } },
      },
      format: route.request().postDataJSON().section ? { text: 'Uneventful recovery after ERCP.' } : { text: 'Subjective:\n- Abdominal pain for 3 days\n\nObjective:\n- T 37.8\n\nAssessment:\n\nPlan:\n- Ultrasound' },
      summary: { text: `Admitted with ${route.request().postDataJSON().refresh ? 'Gallstones, updated' : 'Gallstones'}; ERCP on 4 Dec, recovering.\n\nOpen: bilirubin trend.`, createdAt: '2026-12-04T08:30:00.000Z', model: 'claude-haiku-5-5', modelName: 'Claude Haiku 5.5', cached: false },
      chat: { action: 'book-transport', message: 'Transport prepared.', values: [{ field: 'transport-to', value: 'Keila Hooldekodu' }, { field: 'transport-mode', value: 'Wheelchair' }, { field: 'transport-time', value: '2026-12-05T10:00' }, { field: 'transport-oxygen', value: 'true' }] },
      diagnoses: { suggestions: [{ code: 'I10', name: 'Essential (primary) hypertension', et: 'Essentsiaalne hüpertensioon', evidence: 'On amlodipine.' }] },
    };
    if (kind === 'summary' && route.request().postDataJSON().saved) return route.fulfill({ json: savedSummary });
    if (kind === 'summary') { await holdSummary; savedSummary = answers.summary; }
    if (kind === 'chat') {
      const { text } = requests.at(-1).body;
      await holdChat;
      if (failNextChat) {
        failNextChat = false;
        return route.fulfill({ status: 503, json: { error: 'The AI service is busy. Wait a moment and try again.' } });
      }
      const shortcut = { 'Kuidas ühendada patsiendi topeltkirjeid?': 'admin:duplicates', 'Review duplicate': 'duplicate',
        'Kuidas lisan residendi ravimeeskonda?': 'care-teams', 'Create team': 'new-team',
        'Assign this patient': 'care-assignment', 'Give temporary access': 'temporary-access',
        'Where are the scores?': 'scores', 'Open lab order': 'labs', 'Open specialty records': 'tab:specialties',
        'Show dialysis': 'specialty:dialysis', 'Open Child-Pugh': 'score:childpugh', 'Submit merge': 'merge', 'Open duplicates': 'admin:duplicates' }[text];
      if (shortcut) answers.chat = { message: 'Review first.', action: 'open', values: [{ field: 'target', value: shortcut }] };
      else if (text === 'Draft imaging') answers.chat = { message: 'Review first.', action: 'order-imaging', values: [
        { field: 'study', value: 'imaging-xr' }, { field: 'img-region', value: 'chest' }, { field: 'img-question', value: 'Example indication' }] };
      else if (text === 'Draft referral') answers.chat = { message: 'Review first.', action: 'refer', values: [
        { field: 'referral-target', value: 'specialty:cardiology' }, { field: 'referral-question', value: 'Example question' }] };
      else if (text === 'Draft task') answers.chat = { message: 'Review first.', action: 'task', values: [{ field: 'pc-task-label', value: 'Example task' }] };
      else if (text === 'Show lab results') answers.chat = { message: 'Open the lab tab.', action: 'show-view', values: [{ field: 'view', value: 'all' }] };
      else if (text === 'What changed?') answers.chat = { message: 'Example answer', sources: [{ label: 'Background', fields: { allergies: ['Penicillin'] } }], action: 'open-patient', values: [] };
      else if (text === 'Draft entry') answers.chat = { message: 'Review the note.', action: 'new-note', values: [{ field: 'note-body', value: 'Draft for review' }] };
      else if (!text.includes('transport')) answers.chat = { message: 'Example answer', action: 'open-patient', values: [] };
    }
    return route.fulfill({ json: answers[kind] });
  });
  assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
  // Off by default: no AI controls anywhere.
  await page.goto(url + '/');
  await page.locator('.user-menu').waitFor();
  assert.equal(await page.locator('#chat-launcher, [data-ai-summary], [data-ai-format], [data-dx-ai]').count(), 0);
  const administration = page.locator('[data-action="administration"]');
  if (!await administration.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
  await administration.click();
  await openAdminView(page, 'settings');
  const edit = key => page.locator(`[data-admin-edit="setting:${key}"]`);
  const picker = page.locator('#admin-field-value');
  assert.equal(await edit('aiModel').count(), 0);
  const usage = page.locator('[data-ai-usage]');
  const changeField = async (id, value) => {
    await page.locator(`[data-admin-edit="${id}"]`).click();
    await picker.fill(value);
    await page.locator('#admin-field-form [type="submit"]').click();
    await page.locator('#admin-field-form').waitFor({ state: 'hidden' });
  };
  await changeField('ai:openai', 'sk-proj-test-' + 'y'.repeat(40));
  const meter = usage.locator('progress');
  await meter.waitFor();
  assert.equal(await meter.getAttribute('max'), '20');
  assert.match(await usage.innerText(), /EHIS-e hinnang/);
  await changeField('budget:openai', '25,50');
  await usage.locator('[data-action="refresh-ai-usage"]').click();
  await meter.waitFor();
  assert.equal(await meter.getAttribute('max'), '25.5');
  await page.route('**/api/ehr/admin/ai-usage', route => route.fulfill({ json: {
    month: '2026-12', providers: { openai: { spent: 4.75, limit: 20, budget: 25.5, reported: true } },
  } }), { times: 1 });
  await usage.locator('[data-action="refresh-ai-usage"]').click();
  await usage.locator('progress[value="4.75"]').waitFor();
  assert.equal(await meter.getAttribute('max'), '20');
  assert.match(await usage.innerText(), /Jäänud 15,25/);
  assert.equal(await usage.locator('[data-admin-edit]').count(), 0);
  await changeField('ai:openai', '');
  await usage.waitFor({ state: 'hidden' });
  for (const [provider, family, model] of [
    ['codex', 'gpt-', 'gpt-6-luna'], ['openai', 'gpt-', 'gpt-6-luna'],
    ['anthropic', 'claude-', 'claude-haiku-5-5'], ['claude-code', 'claude-', 'claude-haiku-5-5'],
  ]) {
    await edit('aiProvider').click();
    assert.equal(await picker.locator('[value="codex"]').textContent(), 'Codex serveris (testimiseks)');
    await picker.selectOption(provider);
    await page.locator('#admin-field-form [type="submit"]').click();
    await page.locator('#admin-field-form').waitFor({ state: 'hidden' });
    assert.equal(await edit('codexEffort').count(), Number(provider === 'codex'));
    await edit('aiModel').click();
    assert.equal(await picker.getAttribute('aria-label'), 'Tehisintellekti mudel');
    assert.equal(await picker.inputValue(), model);
    const options = await picker.locator('option').evaluateAll(items => items.map(item => [item.value, item.textContent]));
    assert.equal(options.length, 5);
    assert.match(options[0][1], /\$0,1 \/ \$0,5/);
    assert.ok(options.every(([id, label]) => id.startsWith(family) && label.includes('EKI')));
    await page.locator('[data-action="admin-cancel"]').click();
  }
  await openAdminView(page, 'roles');
  await page.locator('[data-role-edit="doctor"]').click();
  await page.locator('details:has(#role-chat-effort) summary').click();
  await page.locator('[name="role-chat-model"][value="claude-opus-5-5"]').check();
  await page.locator('#role-chat-effort').selectOption('high');
  await page.locator('button[form="role-form"]').click();
  await page.locator('#role-form').waitFor({ state: 'hidden' });
  await page.locator('#chat-launcher').click();
  assert.equal(await page.locator('#chat-chart').count(), 0);
  assert.equal(await page.locator('#chat-model option').count(), 2);
  assert.equal(await page.locator('#chat-effort option').count(), 3);
  assert.match(await page.locator('#chat-title').innerText(), /Eia\s+Tehisintellekti/);
  const settings = page.locator('#chat-settings'), chatModel = page.locator('#chat-model');
  assert.equal(await settings.getAttribute('aria-label'), 'Vestluse seaded');
  assert.equal(await page.locator('#chat-input').getAttribute('placeholder'), 'Küsi Eialt');
  assert.ok(await chatModel.isHidden());
  const historyButton = page.locator('#chat-history'), threads = page.locator('[data-chat-index]');
  const chatPanel = page.locator('#chat-panel');
  assert.equal(await historyButton.getAttribute('aria-label'), 'Vestluste ajalugu');
  const checkChatSize = async (width, height) => {
    await page.setViewportSize({ width, height });
    const panel = await chatPanel.boundingBox();
    assert.ok(panel.x >= 0 && panel.x + panel.width <= width && panel.y >= 0 && panel.y + panel.height <= height);
    assert.ok(await chatPanel.evaluate(node => node.scrollWidth <= node.clientWidth));
  };
  await checkChatSize(390, 780);
  await settings.click();
  assert.equal(await settings.getAttribute('aria-expanded'), 'true');
  assert.ok(await chatModel.isVisible());
  await checkChatSize(390, 780);
  await page.keyboard.press('Escape');
  assert.ok(await chatModel.isHidden());
  assert.ok(await settings.evaluate(node => node === document.activeElement));
  await page.locator('#chat-input').fill('Kuidas leida analüüside tulemusi?');
  const draftSaved = page.waitForResponse(response => response.url().endsWith('/profile/chat-history') && response.request().postDataJSON().action === 'draft');
  await page.locator('#chat-clear').click();
  assert.equal((await draftSaved).status(), 200);
  await historyButton.click();
  assert.match(await threads.innerText(), /Mustand/);
  await threads.click();
  assert.equal(await page.locator('#chat-input').inputValue(), 'Kuidas leida analüüside tulemusi?');
  await chatPanel.screenshot({ path: 'artifacts/ehr-ai-chat-et.png' });
  await page.locator('#chat-clear').click();
  await page.locator('[data-chat-example]', { hasText: 'topeltkirjeid' }).click();
  await page.locator('#chat-input').press('Enter');
  const shortcut = page.locator('[data-chat-action="open"]');
  await shortcut.waitFor();
  assert.match(await shortcut.innerText(), /Haldus → Võimalikud topeltkirjed/);
  assert.ok(await shortcut.evaluate(el => el.scrollWidth <= el.clientWidth));
  await shortcut.click();
  await page.locator('[data-admin-group="safety"][aria-pressed=true]').waitFor();
  assert.ok(await chatPanel.isVisible());
  await page.locator('#chat-input').fill('Kuidas lisan residendi ravimeeskonda?');
  await page.locator('#chat-input').press('Enter');
  await shortcut.filter({ hasText: 'Patsiendiloend → Ravimeeskonnad' }).click();
  await page.locator('.care-team-settings[open] [data-edit-team=""]').waitFor();
  assert.ok(await chatPanel.isVisible());
  await checkChatSize(820, 1024);
  await checkChatSize(1400, 1000);
  await page.locator('#chat-tuck').click();
  assert.ok((await page.locator('#chat-launcher').boundingBox()).width < 30);
  await page.evaluate(() => localStorage.setItem('ehis.language', 'en'));
  async function openChart() {
    await page.reload();
    await page.locator('.user-menu').waitFor();
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('[data-patient="DEMO-2048"]').first().click();
    if (await page.locator('#access-form').count()) {
      await page.locator('[name="access-reason"][value="treatment"]').check();
      await page.locator('button[form="access-form"]').click();
      await page.locator('#access-form').waitFor({ state: 'hidden' });
    }
  }
  await openChart();

  // The AI summary heads the chart summary and is written only on request; it shows when it was written and can be updated.
  assert.equal(await page.locator('[data-action="patient-summary"]').count(), 0);
  assert.equal(await page.locator('.action-menu [data-ai-summary]').count(), 0, 'The summary is not also in the More menu');
  assert.equal(requests.filter(item => item.kind === 'summary').length, 0, 'Opening a chart with no draft needs no separate AI request');
  await page.locator('#ai-summary [data-ai-summary]').click();
  await page.locator('#ai-summary .rich-text').waitFor();
  assert.equal(requests.filter(item => item.kind === 'summary' && !item.body.saved).length, 1, 'Opening the chart does not write a summary');
  assert.match(await page.locator('#ai-summary').innerText(), /0?4 Dec 2026 · 10:30[\s\S]*Gallstones/);
  assert.match(await page.locator('#ai-summary [data-ai-written]').getAttribute('title'), /Written 0?4 Dec 2026 · 10:30 · Claude Haiku 5\.5/);
  assert.equal(requests.at(-1).body.patientId, 'DEMO-2048');
  assert.equal(requests.at(-1).body.refresh, false);
  await page.screenshot({ path: 'artifacts/ehr-ai-summary.png' });
  await page.locator('#ai-summary [data-ai-refresh]').click();
  await page.locator('#ai-summary .rich-text', { hasText: 'Gallstones, updated' }).waitFor();
  assert.equal(requests.at(-1).body.refresh, true);
  // A summary being written shows its progress and cannot be asked for twice.
  let release;
  holdSummary = new Promise(resolve => { release = resolve; });
  const asked = requests.length;
  await page.locator('#ai-summary [data-ai-refresh]').click();
  await page.locator('#ai-summary[aria-busy="true"]').waitFor();
  assert.match(await page.locator('#ai-summary').innerText(), /Updating the summary/);
  assert.ok(await page.locator('#ai-summary [data-ai-refresh]').isDisabled(), 'An update cannot be asked for twice');
  release();
  await page.locator('#ai-summary:not([aria-busy])').waitFor();
  assert.equal(requests.length, asked + 1);
  assert.equal(await page.locator('[data-feedback]', { hasText: 'is ready' }).count(), 0, 'No notice while the summary is on screen');
  // Off screen, the summary announces itself when it is ready.
  holdSummary = new Promise(resolve => { release = resolve; });
  await page.locator('#ai-summary [data-ai-refresh]').click();
  await page.locator('#ai-summary[aria-busy="true"]').waitFor();
  await page.locator('.care-nav [data-care="documentation"]').click();
  await page.locator('#ai-summary').waitFor({ state: 'detached' });
  release();
  await page.locator('[data-feedback]', { hasText: 'The AI summary for Maya Bennett is ready.' }).waitFor();
  await page.locator('.care-nav [data-care="chart"]').click();
  holdSummary = null;
  // Reloaded, the chart shows the kept summary without writing a new one.
  const written = requests.filter(item => item.kind === 'summary' && !item.body.saved).length;
  // Save the stubbed drafts in the disposable site so opening and background checks use the real API.
  const workspace = await (await page.request.get(url + '/api/ehr/workspace')).json();
  const db = new PostgresDatabase(path.join(directory, 'ehr'));
  try {
    let draft;
    const ai = createAi(db, {
      settings: () => ({ aiProvider: 'fake', aiModel: savedSummary.model }), providers: { fake: async () => draft.text },
      currentTime: () => draft.createdAt, presentedWorkspace: () => workspace, canRead: () => true,
      json: async req => req.body, seal: () => 'ab'.repeat(32), fields() {}, disclose() {}, event() {}, send() {},
      fail(status, message) { throw new Error(message); },
    });
    for (const language of ['en', 'et']) {
      if (language === 'et') {
        // The earlier Estonian draft predates five measurements and a signed report.
        const chart = workspace.records.find(record => record.patient.id === 'DEMO-2048');
        const later = new Set(chart.observations.filter(row => row.encounterId === 'current').slice(-5));
        chart.observations = chart.observations.filter(row => !later.has(row));
        chart.imaging.splice(chart.imaging.findLastIndex(row => row.encounterId === 'current'), 1);
      }
      draft = language === 'en' ? savedSummary : { createdAt: '2025-11-12T08:30:00Z', text: 'Patsient taastub.' };
      await ai.handle({ method: 'POST', body: { patientId: 'DEMO-2048', encounterId: 'current', language } }, {}, '/ai/summary', workspace.currentUser, {});
    }
  } finally { db.close(); }
  await openChart();
  await page.locator('#ai-summary .rich-text', { hasText: 'Gallstones, updated' }).waitFor();
  assert.equal(await page.locator('#ai-summary [data-ai-summary]').count(), 0);
  const notice = page.locator('#ai-summary .ai-summary-changes');
  assert.equal(await notice.count(), 0);
  for (const body of ['New fictional finding.', 'Second fictional finding.']) {
    const response = await page.request.post(url + '/api/ehr/notes', { headers: { 'X-Demo-Role': 'clinician' },
      data: { patientId: 'DEMO-2048', encounterId: 'current', kind: 'clinical', body } });
    assert.equal(response.status(), 200);
  }
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await notice.filter({ hasText: '2 entries' }).waitFor();
  const toggle = page.locator('[data-ai-toggle]');
  await toggle.press('Enter');
  assert.equal(await page.locator('#ai-summary-text').isVisible(), false);
  assert.ok(await notice.isVisible(), 'New information remains visible when the narrative is collapsed');
  await toggle.click();
  assert.ok(await page.locator('#ai-summary-text').isVisible());
  assert.match(await notice.innerText(), /^New information · 2 entries$/);
  for (const language of ['et', 'en']) {
    await page.locator('.user-menu').click();
    await page.locator('#profile-language').selectOption(language);
    await page.locator('#detail-dialog .close-button').click();
    const summary = page.locator('#ai-summary');
    assert.match(await summary.innerText(), language === 'et' ? /2025[\s\S]*Patsient taastub/ : /2026[\s\S]*Gallstones, updated/);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await notice.filter({ hasText: language === 'et' ? 'Uued andmed · 2 sissekannet' : 'New information · 2 entries' }).waitFor();
    if (language === 'et') assert.match(await notice.innerText(), /5 analüüsitulemust, 1 radioloogiauuring/);
    for (const width of [390, 820, 1400]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.ok(await summary.evaluate(box => box.scrollWidth <= box.clientWidth + 1));
      assert.ok(await summary.locator('[data-ai-refresh]').isVisible());
      // Simulate long lists in the browser only. They must not move the overview or the clinical course below it.
      const layout = await summary.evaluate(box => {
        const chart = box.closest('.chart-layout'), course = chart.querySelector('.events-panel');
        const before = box.getBoundingClientRect(), gap = course.getBoundingClientRect().top - before.bottom;
        const rows = ['.chart-medication', '.chart-home-medicine'].map(selector => chart.querySelector(selector));
        const copies = rows.flatMap(row => Array.from({ length: 20 }, () => {
          const copy = row.closest('li').cloneNode(true);
          row.closest('ul').append(copy);
          return copy;
        }));
        const after = box.getBoundingClientRect();
        const summaryTop = chart.querySelector('.chart-diagnoses').getBoundingClientRect();
        const text = box.querySelector('.rich-text').getBoundingClientRect(), panel = box.querySelector('.panel-body').getBoundingClientRect();
        copies.forEach(copy => copy.remove());
        return {
          gap, filled: panel.width - text.width,
          alongside: summaryTop.left > after.right && summaryTop.top === after.top,
          stable: summaryTop.left < after.right || before.top === after.top && before.height === after.height,
        };
      });
      assert.ok(layout.stable && layout.gap >= 0 && layout.gap <= 10, 'The clinical course stays directly below the AI overview even with long medicine lists');
      assert.ok(layout.filled <= 24, 'The overview text uses the whole card');
      if (width === 1400) assert.ok(layout.alongside, 'Diagnoses start beside the AI overview');
      await summary.screenshot({ path: `artifacts/ehr-summary-changes-${language}-${width}.png` });
      if (width === 1400) await page.locator('.summary-panel').screenshot({ path: `artifacts/ehr-overview-ai-${language}.png` });
    }
  }
  assert.equal(requests.filter(item => item.kind === 'summary' && !item.body.saved).length, written);
  assert.equal(requests.filter(item => item.kind === 'summary' && item.body.saved).length, 0, 'The saved summary arrives with the chart');
  await page.locator('#ai-summary [data-ai-refresh]').click();
  await notice.waitFor({ state: 'detached' });
  assert.equal(requests.filter(item => item.kind === 'summary' && !item.body.saved).length, written + 1);

  // Formatting in the note editor, then undo.
  await page.locator('.care-nav [data-care="documentation"]').click();
  await page.locator('[data-action="new-document"]').first().click();
  await page.locator('#note-kind').selectOption('clinical');
  const body = page.locator('#note-body'), surface = page.locator('.rich-text-editor:has(#note-body) .rich-text-surface');
  await surface.fill('pt c/o abd pain 3 days t 37.8 plan us');
  await page.locator('[data-ai-format="note-body"]').click();
  await page.locator('[data-ai-undo="note-body"]').waitFor();
  assert.match(await body.inputValue(), /^Subjective:/);
  assert.match(await surface.innerText(), /Abdominal pain/);
  assert.equal(requests.at(-1).body.kind, 'clinical');
  await page.screenshot({ path: 'artifacts/ehr-ai-format.png' });
  await page.locator('[data-ai-undo="note-body"]').click();
  assert.equal(await body.inputValue(), 'pt c/o abd pain 3 days t 37.8 plan us');
  await page.locator('#detail-dialog .close-button').click();
  if (await page.locator('#detail-dialog[open]').count()) await page.locator('#detail-dialog .close-button').click();
  await page.locator('#detail-dialog[open]').waitFor({ state: 'detached' }).catch(() => {});

  // A diagnosis suggestion opens the diagnosis form with the code chosen; nothing is saved.
  await page.locator('.care-nav [data-care="chart"]').click();
  await clickChartControl(page.locator('.encounter-item[data-encounter="current"]').first());
  await page.locator('[data-dx-ai]').evaluate(button => button.click());
  await page.locator('[data-dx-ai-pick="I10"]').click();
  assert.equal(await page.locator('#dx-code').inputValue(), 'I10');
  await page.keyboard.press('Escape');

  // A discharge summary section is formatted as that section, without the note headings.
  await page.locator('[data-epi-new="epicrisis"]').evaluate(button => button.click());
  const editor = page.locator('#detail-dialog');
  const position = await editor.boundingBox();
  await page.locator('[data-epi-tab="labs"]').click();
  const labs = page.locator('[data-epi-panel="labs"]');
  const defaults = await labs.locator('[data-epi-lab]:checked').count();
  assert.ok(defaults > 0);
  await labs.locator('[data-epi-select="none"]').click();
  await labs.locator('[data-epi-search]').fill('CBC-5Diff');
  const diff = labs.locator('table:visible');
  assert.equal(await diff.count(), 1);
  await diff.locator('[data-epi-group="sample"]').first().check();
  assert.ok(await diff.locator('[data-epi-lab]:checked').count() > 1);
  assert.ok(await diff.locator('[data-epi-group="panel"]').evaluate(box => box.indeterminate));
  await diff.locator('[data-epi-group="panel"]').check();
  assert.equal(await diff.locator('[data-epi-lab]:not(:checked)').count(), 0);
  await diff.locator('[data-epi-group="test"]').first().uncheck();
  assert.equal(await diff.locator('tbody tr:first-child [data-epi-lab]:checked').count(), 0);
  await labs.locator('[data-epi-search]').clear();
  await labs.locator('[data-epi-select="default"]').click();
  assert.equal(await labs.locator('[data-epi-lab]:checked').count(), defaults);
  await page.locator('[data-epi-tab="imaging"]').click();
  assert.deepEqual(await editor.boundingBox(), position);
  await page.locator('[data-epi-tab="summary"]').click();
  assert.ok(await page.locator('#epi-preview .epi-labs').count());
  await page.locator('[data-epi-jump]').selectOption('course');
  const courseTop = (await page.locator('[data-epi-part="course"]').boundingBox()).y;
  assert.ok(courseTop > (await page.locator('[data-epi-jump]').boundingBox()).y && courseTop < position.y + position.height / 2);
  await page.locator('[data-epi-tab="documentation"]').click();
  assert.match(await page.locator('#epi-section-anamnesis').inputValue(), /^Three days of episodic right upper abdominal pain/, 'The history carries over without an attribution line');
  const history = page.locator('.epi-field:has(#epi-section-anamnesis)');
  assert.equal(await history.locator('[data-epi-generate], [data-ai-format], [data-ai-interpret], [data-epi-suggestion]').count(), 0);
  assert.ok(await history.locator('[data-epi-refresh="anamnesis"]').isVisible());
  const course = page.locator('#epi-section-course');
  const initial = await course.inputValue();
  await page.locator('[data-epi-generate="course"]').click();
  await page.locator('[data-epi-reference]').click();
  assert.match(await page.locator('[data-epi-sources]').innerText(), /Morning review/);
  assert.equal(await course.inputValue(), initial);
  assert.deepEqual(requests.at(-1).body, { patientId: 'DEMO-2048', kind: 'epicrisis', encounterId: 'current', section: 'course', language: 'en' });
  await page.locator('[data-epi-apply]').click();
  assert.equal(await course.inputValue(), 'Improving after ERCP.');
  await page.locator('[data-epi-undo="course"]').click();
  assert.equal(await course.inputValue(), initial);
  await page.locator('[data-epi-generate="course"]').click();
  await page.locator('[data-epi-apply]').waitFor();
  await page.locator('.rich-text-editor:has(#epi-section-course) .rich-text-surface').fill('uneventful recovery after ercp');
  await page.locator('[data-epi-apply]').click();
  assert.equal(await course.inputValue(), 'uneventful recovery after ercp', 'Later typing survives an outdated draft');
  await page.locator('[data-ai-format="epi-section-course"]').click();
  await page.locator('[data-ai-undo="epi-section-course"]').waitFor();
  assert.equal(await course.inputValue(), 'Uneventful recovery after ERCP.');
  assert.deepEqual([requests.at(-1).body.kind, requests.at(-1).body.section], ['epicrisis', 'course']);
  await page.screenshot({ path: 'artifacts/ehr-ai-discharge.png' });
  await page.locator('#detail-dialog .close-button').click();
  if (await page.locator('#detail-dialog[open]').count()) await page.locator('#detail-dialog .close-button').click();
  await page.locator('#detail-dialog[open]').waitFor({ state: 'detached' }).catch(() => {});

  // Only proposals have a UI action, and it takes a click to open a form.
  assert.equal(await page.locator('[data-action="open-command"], #command-input').count(), 0);
  const launcher = page.locator('#chat-launcher'), input = page.locator('#chat-input');
  const tab = await launcher.boundingBox();
  assert.ok(tab.width < 30 && tab.x + tab.width === 1400, 'Tucked against the right edge');
  await page.keyboard.press('/');
  assert.ok(await input.evaluate(node => node === document.activeElement));
  await page.keyboard.press('Escape');
  assert.ok(await launcher.evaluate(node => node === document.activeElement));
  await launcher.click();
  await page.locator('#chat-minimise').click();
  const bubble = await launcher.boundingBox();
  assert.ok(bubble.x > 1300 && bubble.y > 900 && bubble.width > 40);
  await launcher.click();
  const ask = async text => {
    await input.fill(text);
    await input.press('Enter');
    await page.locator('#chat-log:not([aria-busy]) .chat-answer').last().waitFor();
  };
  const initialHeight = (await input.boundingBox()).height;
  await input.fill('First\nSecond\nThird\nFourth\nFifth');
  assert.ok((await input.boundingBox()).height > initialHeight, 'The question grows to fit several lines');
  await input.clear();
  const box = await input.boundingBox();
  await page.mouse.move(box.x + box.width - 5, box.y + box.height - 5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 5, box.y + box.height + 25, { steps: 4 });
  await page.mouse.up();
  assert.ok((await input.boundingBox()).height > initialHeight, 'Dragging the resize handle expands the question');
  assert.equal(await input.getAttribute('placeholder'), 'Ask Eia');
  assert.ok(await chatModel.isHidden());
  await settings.click();
  await chatModel.selectOption('claude-opus-5-5');
  await page.locator('#chat-effort').selectOption('high');
  failNextChat = true;
  await input.fill('What changed?');
  await input.press('Enter');
  await page.locator('#chat-status', { hasText: 'busy' }).waitFor();
  assert.equal(await input.inputValue(), 'What changed?');
  assert.ok(await chatModel.isHidden(), 'Sending collapses settings without changing the model');
  assert.ok(await page.locator('#chat-send').isEnabled());
  await ask('What changed?');
  assert.equal(await page.locator('.chat-question').count(), 1, 'Retry shows the question once');
  await page.locator('.chat-sources summary').click();
  assert.match(await page.locator('.chat-sources').innerText(), /Penicillin/);
  assert.equal(requests.at(-1).body.model, 'claude-opus-5-5');
  assert.equal(requests.at(-1).body.effort, 'high');
  assert.equal(requests.at(-1).body.patientId, 'DEMO-2048');
  assert.equal(requests.at(-1).body.encounterId, 'current');
  assert.equal(await page.locator('[data-chat-action]').count(), 0);
  assert.ok(await page.locator('#chat-view').innerText());
  await input.fill('Follow-up <draft>');
  await page.locator('#chat-clear').click();
  assert.equal(await input.inputValue(), '');
  await historyButton.click();
  assert.equal(await threads.count(), 1);
  assert.match(await threads.innerText(), /Follow-up <draft>/);
  await threads.click();
  assert.equal(await input.inputValue(), 'Follow-up <draft>');
  assert.equal(await page.locator('.chat-sources summary').count(), 1);
  await ask('Show lab results');
  assert.deepEqual(requests.at(-1).body.history, [{ question: 'What changed?', answer: 'Example answer' }]);
  await page.locator('[data-chat-action="show-view"]').click();
  await page.locator('.care-nav [data-care="lab"][aria-current]').waitFor();
  assert.ok(await input.isVisible(), 'A chat navigation action keeps the panel open');
  assert.equal(await page.locator('.chat-answer').count(), 2, 'Same chart keeps the conversation');
  await page.locator('#chat-chart').uncheck();
  await historyButton.click();
  assert.equal(await threads.count(), 0, 'Unattached chats cannot access chart conversations');
  await page.keyboard.press('Escape');
  await ask('How do I find lab trends?');
  assert.match(requests.at(-1).body.view, /^lab /);
  assert.equal(requests.at(-1).body.patientId, undefined);
  assert.deepEqual(requests.at(-1).body.history, []);
  await page.locator('#chat-chart').check();
  const writes = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'GET' && !path.includes('/ai/') && !path.endsWith('/session') && !path.endsWith('/session/activity')) writes.push(path);
  });
  await ask('Draft entry');
  assert.equal(await page.locator('#note-form').count(), 0);
  await page.locator('[data-chat-action="new-note"]').click();
  assert.equal(await page.locator('#note-body').inputValue(), 'Draft for review');
  assert.match(await surface.innerText(), /Draft for review/);
  assert.deepEqual(writes, [], 'Prefilling an entry does not submit it');
  await page.locator('#detail-dialog .close-button').click();
  if (await page.locator('#detail-dialog[open]').count()) await page.locator('#detail-dialog .close-button').click();
  await page.locator('#detail-dialog[open]').waitFor({ state: 'detached' });
  await launcher.click();
  await ask('telli transport to Keila nursing');
  assert.equal(await page.locator('#detail-dialog[open]').count(), 0);
  await page.locator('[data-chat-action="book-transport"]').click();
  await page.locator('#detail-dialog [data-ai-command]').waitFor();
  assert.equal(requests.at(-1).kind, 'chat');
  assert.equal(await page.locator('#transport-to').inputValue(), 'Keila Hooldekodu');
  assert.equal(await page.locator('#transport-mode').inputValue(), 'Wheelchair');
  assert.equal(await page.locator('#transport-time').inputValue(), '05/12/2026 10:00');
  assert.equal(await page.locator('#transport-oxygen').isChecked(), true);
  await page.locator('#detail-dialog .close-button').click();
  if (await page.locator('#detail-dialog[open]').count()) await page.locator('#detail-dialog .close-button').click();
  await page.locator('#detail-dialog[open]').waitFor({ state: 'detached' });
  assert.deepEqual(writes, [], 'Reviewing drafts does not save anything or open a chart');
  await launcher.click();
  await page.locator('#chat-clear').click();
  await page.screenshot({ path: 'artifacts/ehr-ai-chat.png' });
  await checkChatSize(390, 780);
  await page.screenshot({ path: 'artifacts/ehr-ai-chat-mobile.png' });
  await historyButton.click();
  assert.equal(await threads.count(), 2);
  await chatPanel.screenshot({ path: 'artifacts/ehr-ai-chat-history.png' });
  await threads.filter({ hasText: 'Draft entry' }).click();
  assert.equal(await page.locator('[data-chat-action]').count(), 0, 'Reopening a chat does not revive a used proposal');
  await checkChatSize(820, 1024);
  for (const question of ['First', 'Second', 'Third', 'Fourth']) await ask(question);
  assert.equal(requests.at(-1).body.history.length, 4);
  await page.locator('#chat-clear').click();
  await historyButton.click();
  await threads.filter({ hasText: 'Draft entry' }).click();
  assert.equal(await page.locator('.chat-answer').count(), 6, 'The full transcript outlasts the model context');
  await page.locator('#chat-clear').click();
  await ask('Submit merge');
  assert.equal(await page.locator('[data-chat-action]').count(), 0, 'Unknown immediate actions are discarded');
  await ask('Open specialty records');
  await shortcut.click();
  await page.locator('.care-nav [data-care="specialties"][aria-current]').waitFor();
  assert.ok(await chatPanel.isVisible());
  await ask('Show dialysis');
  await shortcut.click();
  await page.locator('#workspace h1', { hasText: 'Dialysis' }).waitFor();
  writes.length = 0;
  for (const [question, selector, expected] of [
    ['Where are the scores?', '#pc-score-search'], ['Open Child-Pugh', '#pc-score-form[data-score="childpugh"]'],
    ['Open lab order', '[data-action="confirm-order"]'],
    ['Create team', '#team-form'], ['Assign this patient', '#care-form[data-for="DEMO-2048"]'],
    ['Give temporary access', '#grant-access-form'],
    ['Draft referral', '#referral-target', 'specialty:cardiology'], ['Draft imaging', '#img-region', 'chest'],
    ['Draft task', '#pc-task-label', 'Example task'],
  ]) {
    await ask(question);
    assert.equal(await page.locator('#detail-dialog[open]').count(), 0);
    await page.locator('[data-chat-action]').click();
    const control = page.locator('#detail-dialog ' + selector);
    await control.waitFor({ state: 'attached' });
    if (expected) assert.equal(await control.inputValue(), expected);
    await page.locator('#detail-dialog .close-button').click();
    if (await page.locator('#detail-dialog[open]').count()) await page.locator('#detail-dialog .close-button').click();
    await launcher.click();
  }
  assert.deepEqual(writes.filter(path => !path.endsWith('/profile/chat-history')), [], 'Chat never submits a clinical form');
  await page.locator('#chat-clear').click();
  await checkChatSize(1400, 1000);
  holdChat = new Promise(resolve => { release = resolve; });
  await input.fill('Background question');
  await input.press('Enter');
  await page.locator('#chat-log[aria-busy]').waitFor();
  const status = page.locator('#chat-status');
  assert.match(await status.innerText(), /Thinking/);
  assert.ok(await status.evaluate(node => node.getAnimations({ subtree: true }).length > 0));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await status.evaluate(node => node.getAnimations({ subtree: true }).length), 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('.workarea-nav [data-care="infection"]').click();
  assert.ok(await input.isVisible(), 'Leaving a chart for infection control keeps chat open');
  assert.equal(await page.locator('.chat-question').count(), 0);
  assert.equal(await page.locator('#chat-model').inputValue(), 'claude-opus-5-5');
  assert.equal(await page.locator('#chat-effort').inputValue(), 'high');
  assert.equal(await page.locator('#chat-chart').count(), 0, 'No stale chart on a list');
  await historyButton.click();
  assert.equal(await threads.filter({ hasText: 'Background question' }).count(), 0, 'The list has no access to chart history');
  await page.locator('#chat-back').click();
  const response = page.waitForResponse('**/ai/chat');
  release();
  await response;
  await page.locator('.workarea-nav [data-care="patients"]').click();
  assert.ok(await input.isVisible());
  await ask('How do I filter the patient list?');
  assert.equal(requests.at(-1).body.patientId, undefined);
  assert.deepEqual(requests.at(-1).body.history, []);
  assert.equal(await page.locator('.chat-answer').count(), 1);
  assert.equal(await page.locator('[data-chat-action]').count(), 0);
  await clickChartControl(page.locator('[data-patient-scope="all"]'));
  await page.locator('[data-patient="DEMO-2048"]').first().click();
  await page.locator('.care-nav').waitFor();
  assert.ok(await input.isVisible(), 'Opening a patient keeps chat open');
  assert.ok(await page.locator('#chat-chart').isChecked());
  assert.equal(await page.locator('.chat-answer').count(), 0);
  await page.locator('#chat-minimise').click();
  await page.locator('.workarea-nav [data-care="infection"]').click();
  assert.ok(await launcher.isVisible(), 'Manually minimised chat stays minimised');
  // General conversations are private to the signed-in profile and hospital.
  // The model route is stubbed here, but history requests go to PostgreSQL.
  await launcher.click();
  await historyButton.click();
  const saved = page.locator('[data-chat-saved]');
  await saved.filter({ hasText: 'Kuidas leida analüüside tulemusi?' }).click();
  await input.waitFor();
  assert.equal(await input.inputValue(), 'Kuidas leida analüüside tulemusi?', 'Reload keeps the Estonian draft');
  await input.fill('My unfinished question');
  await page.locator('#chat-minimise').click();
  await page.locator('.header-actions [data-action="sign-out"]').click();
  await page.locator('.signin-page').waitFor();
  assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
  await page.goto(url + '/?signed-in');
  await launcher.click();
  await historyButton.click();
  await saved.filter({ hasText: 'My unfinished question' }).waitFor();
  await chatPanel.screenshot({ path: 'artifacts/ehr-ai-chat-saved.png' });
  await page.locator('#chat-delete').click();
  await input.waitFor();
  assert.equal(await input.inputValue(), '');
  await page.reload();
  await launcher.click();
  await historyButton.click();
  await page.locator('#chat-history-status', { hasText: 'No chats yet.' }).waitFor();
  assert.equal(await saved.count(), 0, 'Manual clear survives reload');
  // Set up a fictional marked record independently of Eia, then stop at the real confirmation.
  const headers = { 'X-Demo-Role': 'clinician' };
  const registered = await page.request.post(url + '/api/ehr/patients', { headers, data: { name: 'Maia Bennet', personalCode: '38001085718',
    contact: { address: null, phone: null, email: null, nextOfKin: null } } });
  assert.equal(registered.status(), 200, registered.ok() ? '' : await registered.text());
  const duplicate = (await registered.json()).registeredPatientId;
  const marked = await page.request.post(url + '/api/ehr/patients/' + duplicate + '/duplicate', { headers, data: { duplicateOf: 'DEMO-2048', reason: 'Fictional duplicate' } });
  assert.equal(marked.status(), 200, marked.ok() ? '' : await marked.text());
  await page.reload();
  await launcher.click();
  await ask('Open duplicates');
  await shortcut.click();
  await page.locator('[data-adt-open="' + duplicate + '"]').click();
  if (await page.locator('#access-form').count()) {
    await page.locator('[name="access-reason"][value="treatment"]').check();
    await page.locator('button[form="access-form"]').click();
  }
  await page.locator('#chat-chart').waitFor();
  writes.length = 0;
  await ask('Review duplicate');
  assert.equal(await page.locator('#adt-merge-form').count(), 0);
  await shortcut.click();
  assert.equal(await page.locator('#adt-merge-form').getAttribute('data-target'), 'DEMO-2048');
  assert.match(await page.locator('#adt-merge-form').innerText(), /Fictional duplicate/);
  await page.locator('[data-ai-command] summary').click();
  assert.match(await page.locator('[data-ai-command]').innerText(), /Review first/);
  await page.locator('#detail-dialog .close-button').click();
  assert.deepEqual(writes.filter(path => !path.endsWith('/profile/chat-history')), []);
  assert.deepEqual(errors, []);
  console.log('AI assistant browser check passed.');
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  await removeTestSite(directory);
}
