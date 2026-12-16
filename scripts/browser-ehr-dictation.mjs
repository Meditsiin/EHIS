import { createTestSite, removeTestSite } from './test-site.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { demoPassword } from '../server/ehr-security.mjs';

// A stand-in OpenAI API: the dictation flow runs end to end without a real key.
const transcriptions = [], replies = [];
let quotaGone = false, transcript = 'Dictated sentence.';
let releaseTranslation;
const openai = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  transcriptions.push({ url: req.url, body: Buffer.concat(chunks).toString('latin1') });
  if (quotaGone) return res.writeHead(429, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { code: 'insufficient_quota' } }));
  const reply = req.url === '/responses' ? replies.shift() : null;
  const answer = req.url === '/responses' ? { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: typeof reply === 'string' ? reply : JSON.stringify(reply) }] }] } : { text: transcript };
  if (reply?.translation === 'What is bothering you?' && JSON.parse(transcriptions.at(-1).body).stream) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const event = data => res.write('data: ' + JSON.stringify(data) + '\n\n');
    event({ type: 'response.output_text.delta', delta: '{"language":"ru","translation":"What is' });
    await new Promise(resolve => { releaseTranslation = resolve; });
    event({ type: 'response.output_text.delta', delta: ' bothering you?"}' });
    event({ type: 'response.completed', response: answer });
    return res.end();
  }
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
});
openai.listen(0, '127.0.0.1');
await once(openai, 'listening');
const directory = await createTestSite(path.join(tmpdir(), 'ehr-dictation-browser-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(directory, 'ehr'), OPENAI_API_KEY: 'sk-proj-test-' + 'y'.repeat(40), OPENAI_BASE_URL: `http://127.0.0.1:${openai.address().port}` },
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
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-fake-device-for-media-stream'] });
  const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Tallinn', permissions: ['microphone'] });
  await context.addInitScript(() => {
    if (!localStorage.getItem('ehis.language')) localStorage.setItem('ehis.language', 'en');
    window.recorders = [];
    // Each stop delivers one chunk of "audio"; the real recorder would deliver Opus in WebM.
    window.MediaRecorder = class {
      constructor(stream, options) { Object.assign(this, { stream, options, state: 'inactive', mimeType: 'audio/webm;codecs=opus' }); window.recorders.push(this); }
      start() { this.startTime = performance.now(); this.state = 'recording'; }
      stop() {
        if (this.state === 'inactive') return;
        this.state = 'inactive';
        setTimeout(() => { this.ondataavailable?.({ data: new Blob(['fake audio'], { type: this.mimeType }) }); this.onstop?.(); }, 30);
      }
    };
    // Live translation listens for pauses; the test sets window.level to "speak" and back to 0 for silence.
    window.level = 0;
    window.AudioContext = class {
      createAnalyser() { return { fftSize: 256, getFloatTimeDomainData: samples => samples.fill(window.level) }; }
      createMediaStreamSource() { return { connect() {} }; }
      close() { return Promise.resolve(); }
    };
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = constraints => window.denyMicrophone ? Promise.reject(new DOMException('Denied', 'NotAllowedError')) : getUserMedia(constraints);
  });
  const page = await context.newPage(), errors = [];
  page.setDefaultNavigationTimeout(120000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId: 'demo-andres', password: demoPassword } })).status(), 200);
  async function openChart() {
    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor();
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await page.locator('#patient-scope').selectOption('all');
    await page.locator('[data-patient="DEMO-2048"]').first().click();
    if (await page.locator('#access-form').count()) {
      await page.locator('[name="access-reason"][value="treatment"]').check();
      await page.locator('button[form="access-form"]').click();
      await page.locator('#access-form').waitFor({ state: 'hidden' });
    }
    await page.locator('.care-nav [data-care="documentation"]').click();
  }
  const open = () => page.locator('[data-action="new-document"]').first().click();
  const button = page.locator('[data-nu-dictate="note-body"]');
  const status = page.locator('#note-body-dictation-status');
  const body = page.locator('#note-body');
  const surface = page.locator('.rich-text-editor:has(#note-body) .rich-text-surface');
  // The click waits for the microphone before recording starts.
  const recording = () => page.waitForFunction(() => document.querySelector('[data-nu-dictate="note-body"]')?.getAttribute('aria-pressed') === 'true');

  // Without a speech model (the AI assistant is off) there is no Dictate button at all.
  await openChart();
  await open();
  await surface.waitFor();
  assert.equal(await button.count(), 0, 'No dictation without a speech model');
  assert.equal((await page.request.put(url + '/api/ehr/admin/settings/aiProvider', { data: { value: 'openai' }, headers: { 'X-Demo-Role': 'clinician' } })).status(), 200);

  await openChart();
  assert.equal(await page.evaluate(() => (document.permissionsPolicy || document.featurePolicy).allowsFeature('microphone')), true, 'The server permits microphone access for dictation');
  await open();
  const toolbar = page.locator('.rich-text-editor:has(#note-body) .rich-text-toolbar');
  assert.equal(await toolbar.locator('[data-nu-dictate="note-body"]').count(), 1, 'Dictate is an icon in the editor toolbar');
  assert.equal(await toolbar.locator('[data-ai-format="note-body"]').count(), 1, 'Format with AI is an icon in the editor toolbar');
  assert.equal(await button.getAttribute('aria-label'), 'Dictate');
  await surface.fill('Existing text.');
  await page.evaluate(() => { window.dictationInputs = 0; document.getElementById('note-body').addEventListener('input', () => window.dictationInputs++); });
  await button.click();
  await recording();
  assert.equal(await button.getAttribute('aria-label'), 'Stop dictation');
  assert.match(await status.innerText(), /Listening/);
  assert.equal(await page.evaluate(() => window.recorders.at(-1).state), 'recording');
  await button.click();
  await page.waitForFunction(() => /Review the text/.test(document.getElementById('note-body-dictation-status').textContent));
  assert.equal(await button.getAttribute('aria-pressed'), 'false');
  assert.equal(await body.inputValue(), 'Existing text. Dictated sentence.');
  assert.match(await surface.innerText(), /Dictated sentence/);
  assert.equal(await page.evaluate(() => window.dictationInputs), 1, 'Dictation updates draft and validation listeners');
  assert.equal(transcriptions.length, 1);
  assert.equal(transcriptions[0].url, '/audio/transcriptions');
  assert.match(transcriptions[0].body, /name="model"\r\n\r\ngpt-transcribe/);
  assert.match(transcriptions[0].body, /name="language"\r\n\r\nen/);
  assert.equal(await page.evaluate(() => window.recorders.at(-1).stream.getTracks().every(track => track.readyState === 'ended')), true, 'The microphone is released');

  // A recorded conversation with the patient becomes a visit draft, inserted only after the clinician confirms consent.
  transcript = 'Doctor: Good morning, what brings you in today? Patient: I have had a headache for three days, mostly in the mornings, and I feel a little sick. Doctor: Any fever? Patient: No.';
  const visit = page.locator('[data-visit-draft]'), insert = visit.locator('[data-visit-insert]');
  async function recordVisit() {
    replies.push({ conversation: true, draft: 'Subjective:\n- headache for 3 days' });
    await button.click();
    await recording();
    await button.click();
    await visit.waitFor();
  }
  await recordVisit();
  assert.equal(await insert.isDisabled(), true, 'The draft cannot be inserted before consent is confirmed');
  assert.equal(await body.inputValue(), 'Existing text. Dictated sentence.', 'Nothing is inserted before consent');
  assert.match(transcriptions.at(-1).body, /Transcript:[\s\S]*headache for three days/);
  await visit.locator('[data-visit-discard]').click();
  assert.equal(await visit.count(), 0);
  assert.match(await status.innerText(), /discarded/);
  assert.equal(await body.inputValue(), 'Existing text. Dictated sentence.', 'A discarded visit leaves the text as it was');
  await recordVisit();
  await visit.locator('[data-visit-consent]').check();
  await insert.click();
  assert.equal(await body.inputValue(), 'Existing text. Dictated sentence.\n\nSubjective:\n- headache for 3 days');
  assert.match(await status.innerText(), /Visit draft inserted/);
  transcript = 'Dictated sentence.';

  // Live translation: each utterance is cut at the pause, translated, and the conversation becomes a visit draft.
  const panel = page.locator('dialog.interpreter'), toggle = panel.locator('[data-interpret-toggle]');
  const say = async (spoken, language, translation, expected = translation) => {
    transcript = spoken;
    replies.push({ language, translation });
    await page.evaluate(() => { window.level = 0.3; });
    await page.waitForTimeout(300);
    const paused = await page.evaluate(() => { window.level = 0; return performance.now(); });
    await panel.locator('.interpreter-translation', { hasText: expected }).waitFor({ timeout: 5000 });
    return page.evaluate(start => window.recorders.at(-1).startTime - start, paused);
  };
  assert.equal(await toolbar.locator('[data-ai-interpret="note-body"]').count(), 1, 'Live translation is an icon in the editor toolbar');
  await page.locator('[data-ai-interpret="note-body"]').click();
  await panel.waitFor();
  await panel.locator('[data-interpret-language]').selectOption('ru');
  await toggle.click();
  await page.waitForFunction(() => document.querySelector('[data-interpret-toggle]')?.getAttribute('aria-pressed') === 'true');
  const gap = await say('Что вас беспокоит?', 'ru', 'What is bothering you?', 'What is');
  console.log(`Live translation closed the first clip ${Math.round(gap)} ms after the pause.`);
  assert.ok(gap > 0 && gap < 650, `The first clip ended ${gap} ms after the pause`);
  assert.equal(await panel.locator('.interpreter-original').innerText(), 'Что вас беспокоит?');
  assert.equal(await panel.locator('.interpreter-translation').innerText(), 'What is');
  assert.equal(await panel.locator('.interpreter-turn').getAttribute('aria-busy'), 'true');
  // Stop mid-phrase. The second translation can finish while the first is still streaming.
  transcript = 'У меня болит голова.';
  replies.push({ language: 'ru', translation: 'My head hurts.' });
  await page.evaluate(() => { window.level = 0.3; });
  await page.waitForTimeout(200);
  await toggle.click();
  await page.evaluate(() => { window.level = 0; });
  await panel.locator('.interpreter-translation', { hasText: 'My head hurts.' }).waitFor({ timeout: 5000 });
  const interpreted = transcriptions.filter(request => request.url === '/responses').at(-1).body;
  assert.match(Buffer.from(interpreted, 'latin1').toString('utf8'), /Patient's language: Russian/);
  assert.equal(await panel.locator('.interpreter-turn').count(), 2);
  assert.equal(await panel.locator('[data-interpret-finish]').isDisabled(), true, 'The draft waits for every translation to finish');
  releaseTranslation();
  await panel.locator('.interpreter-translation', { hasText: 'What is bothering you?' }).waitFor();
  replies.push('Subjective:\n- headache (via interpreter)');
  await page.waitForFunction(() => !document.querySelector('[data-interpret-finish]').disabled);
  assert.equal(await panel.locator('.interpreter-turn[aria-busy]').count(), 0);
  await panel.locator('[data-interpret-finish]').click();
  await panel.locator('[data-visit-draft]').waitFor();
  assert.match(Buffer.from(transcriptions.at(-1).body, 'latin1').toString('utf8'), /What is bothering you[\s\S]*У меня болит голова[\s\S]*My head hurts/, 'The draft follows speech order even when translations finish out of order');
  await panel.locator('[data-visit-consent]').check();
  await panel.locator('[data-visit-insert]').click();
  await panel.waitFor({ state: 'detached' });
  assert.match(await body.inputValue(), /headache \(via interpreter\)$/);
  // Closing the panel mid-utterance discards it.
  await page.locator('[data-ai-interpret="note-body"]').click();
  await toggle.click();
  await page.waitForFunction(() => document.querySelector('[data-interpret-toggle]')?.getAttribute('aria-pressed') === 'true');
  const beforeClose = transcriptions.length;
  await page.evaluate(() => { window.level = 0.3; });
  await page.waitForTimeout(200);
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
  await page.evaluate(() => { window.level = 0; });
  await page.waitForTimeout(300);
  assert.equal(transcriptions.length, beforeClose, 'A closed panel sends nothing');
  assert.equal(await page.evaluate(() => window.recorders.at(-1).stream.getTracks().every(track => track.readyState === 'ended')), true, 'Closing the panel releases the microphone');

  await page.evaluate(() => { window.denyMicrophone = true; });
  await button.click();
  await page.waitForFunction(() => /Allow microphone access/.test(document.getElementById('note-body-dictation-status').textContent));
  assert.equal(await button.getAttribute('aria-pressed'), 'false');
  await page.evaluate(() => { window.denyMicrophone = false; });

  quotaGone = true;
  const unchanged = await body.inputValue();
  await button.click();
  await recording();
  await button.click();
  await page.waitForFunction(() => /used up its AI credit/.test(document.getElementById('note-body-dictation-status').textContent));
  assert.equal(await body.inputValue(), unchanged, 'A failed transcription leaves the text as it was');
  quotaGone = false;

  // Closing the editor while recording throws the recording away.
  const sent = transcriptions.length;
  await button.click();
  await recording();
  await page.evaluate(() => { window.oldRecorder = window.recorders.at(-1); document.getElementById('detail-dialog').close(); });
  await page.locator('#detail-dialog').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.oldRecorder.state), 'inactive', 'Closing the editor stops the recording');
  await page.waitForFunction(() => window.oldRecorder.stream.getTracks().every(track => track.readyState === 'ended'), null, { timeout: 1000 });
  await page.waitForTimeout(200);
  assert.equal(transcriptions.length, sent, 'A discarded recording is not sent');

  await page.evaluate(() => { window.MediaRecorder = undefined; });
  await open();
  assert.equal(await button.isDisabled(), true);
  assert.match(await status.innerText(), /unavailable in this browser/);

  // Automatic detection in both clinician languages, with a reply in the other direction.
  for (const locale of ['et', 'en']) {
    await page.evaluate(value => localStorage.setItem('ehis.language', value), locale);
    await openChart();
    await open();
    await page.locator('[data-ai-interpret="note-body"]').click();
    await panel.waitFor();
    for (const width of [1280, 820, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await panel.evaluate(dialog => [...dialog.querySelectorAll('.dialog-body, .dialog-footer')].every(el => el.scrollWidth <= el.clientWidth + 1)), true, `${locale} at ${width}px`);
    }
    await toggle.click();
    await panel.locator('[data-interpret-toggle][aria-pressed="true"]').waitFor();
    const translated = locale === 'et' ? 'Tere hommikust.' : 'Good morning.';
    transcript = 'Добрий ранок.';
    replies.push({ language: 'uk', translation: translated });
    await page.evaluate(() => { window.level = 0.3; });
    // The patient continues speaking without a pause.
    await panel.locator('.interpreter-translation', { hasText: translated }).waitFor();
    await say(locale === 'et' ? 'Tere.' : 'Hello.', locale, 'Вітаю.');
    const prompt = JSON.parse(Buffer.from(transcriptions.at(-1).body, 'latin1').toString('utf8')).input;
    assert.match(prompt, locale === 'et' ? /Clinician's language: Estonian/ : /Clinician's language: English/);
    assert.match(prompt, /Patient's language: Ukrainian/);
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
    await page.setViewportSize({ width: 1280, height: 844 });
  }
  // A late entry from an earlier admission supplies background, never today's complaint or findings.
  const prior = await page.request.post(url + '/api/ehr/notes', { headers: { 'X-Demo-Role': 'clinician' }, data: {
    patientId: 'DEMO-2048', encounterId: 'previous', kind: 'medical-history', status: 'Signed', eventTime: '2026-12-03T08:30:00Z',
    body: 'Complaints: Old complaint\nFamily history: Earlier family\nSocial history: Earlier social\nObjective findings: Old exam',
  } });
  assert.ok(prior.ok(), String(prior.status()));
  // Use two treating departments on the same admission, with one signed history per visit.
  for (const language of ['en', 'et']) {
    if (language === 'et') {
      const transfer = await page.request.post(url + '/api/ehr/patients/DEMO-2048/encounters/current/transfer', {
        headers: { 'X-Demo-Role': 'clinician' }, data: { ward: 'Ward 4A', departmentId: 'surgery', bed: null, reason: 'Department history test' },
      });
      assert.ok(transfer.ok(), String(transfer.status()));
    }
    await page.evaluate(value => localStorage.setItem('ehis.language', value), language);
    await openChart();
    await page.locator('.care-nav [data-care="chart"]').click();
    await page.locator('.encounter-item[data-encounter="current"]').first().click();
    await page.locator('#chat-launcher').click();
    transcript = language === 'et' ? 'Kui vana on patsient?' : 'How old is the patient?';
    await page.locator('#chat-ask').click();
    await page.locator('[data-voice-stop]').waitFor();
    await page.evaluate(() => { window.level = 0.3; });
    await page.waitForFunction(() => document.querySelector('#chat-recording meter')?.value > 0);
    await page.evaluate(() => { window.level = 0; });
    await page.waitForFunction(text => document.querySelector('#chat-input').value === text, transcript);
    const checkLanguage = () => assert.ok(transcriptions.findLast(req => req.url === '/audio/transcriptions').body.includes('name="language"\r\n\r\n' + language));
    checkLanguage();
    assert.equal(await page.locator('.chat-question').count(), 0, 'Review voice input before sending it');
    await page.locator('#chat-start-visit').click();
    const capture = page.locator('#chat-visit');
    await capture.waitFor();
    assert.equal(await page.locator('#visit-kind').inputValue(), 'medical-history');
    const sample = 'I have a headache. I take Metformin 500 mg. My doctor confirmed migraine.';
    transcript = sample;
    await capture.locator('[data-voice="conversation"]').click();
    await page.locator('#chat-panel').screenshot({ path: 'artifacts/ehr-recording-' + language + '.png' });
    await capture.locator('[data-transcript-only]').click();
    await page.waitForFunction(() => document.querySelector('#visit-text').value.includes('Metformin'));
    assert.equal(await page.locator('#detail-dialog[open]').count(), 0);
    transcript = 'Examination: awake and alert. Possibly unclear phrase.';
    await capture.locator('[data-voice="solo"]').click();
    replies.push({ sections: [
      { heading: 'Complaints', text: 'Headache', quote: 'I have a headache.' },
      { heading: 'Objective findings', text: 'Awake and alert', quote: 'awake and alert' },
    ], checks: [{ heading: 'History of present illness', quote: 'Possibly unclear phrase.' }], medicines: [{ name: 'Metformin', dose: '500 mg', current: true, quote: 'I take Metformin 500 mg.' }],
      diagnoses: [{ code: 'G43.9', asserted: true, quote: 'My doctor confirmed migraine.' }] });
    await capture.locator('[data-voice-stop]').click();
    const review = page.locator('.chat-review');
    await page.locator('.anamnesis-fields').waitFor();
    assert.equal(await page.locator('[data-history-field="0"]').inputValue(), 'Headache');
    checkLanguage();
    assert.equal(await page.locator('[data-history-field="5"]').inputValue(), 'Awake and alert');
    assert.match(await page.locator('#detail-dialog .visit-checks').innerText(), /Possibly unclear phrase/);
    assert.doesNotMatch(await body.inputValue(), /Possibly unclear phrase/);
    assert.match(await page.locator('.visit-source p').textContent(), /Metformin/);
    await page.locator('#detail-dialog').screenshot({ path: 'artifacts/ehr-visit-open-' + language + '.png' });
    const historyEditor = index => page.locator(`.rich-text-editor:has([data-history-field="${index}"]) .rich-text-surface`);
    await historyEditor(1).fill('Fictional history');
    await historyEditor(3).fill('Fictional family history');
    const addition = language === 'et' ? 'Telefonikõne reedel.' : 'Follow-up call.';
    const dictateChange = async () => {
      const add = language === 'et' ? 'Lisa plaani telefonikõne reedel.' : 'Add a follow-up call to the plan.';
      transcript = 'Change headache to morning headache. ' + add;
      replies.push({ changes: [
        { index: 0, before: 'Headache', after: 'Morning headache', quote: 'Change headache to morning headache.' },
        { index: 6, before: '', after: addition, quote: add },
      ] });
      await page.locator('[data-voice-edit]').click();
      await page.locator('.voice-edit [data-voice-stop]').click();
      await page.locator('[data-voice-apply]').waitFor().catch(async error => {
        throw new Error(await page.locator('.voice-edit').innerText(), { cause: error });
      });
      checkLanguage();
      assert.equal(await page.locator('[data-history-field="0"]').inputValue(), 'Headache');
    };
    await dictateChange();
    await page.locator('#detail-dialog').screenshot({ path: 'artifacts/ehr-voice-edit-' + language + '.png' });
    await page.locator('[data-voice-discard]').click();
    await dictateChange();
    await historyEditor(1).fill('Fictional history with a manual edit');
    await page.locator('[data-voice-apply]').click();
    assert.equal(await page.locator('[data-history-field="0"]').inputValue(), 'Headache', 'An outdated change cannot overwrite a manual edit');
    assert.match(await body.inputValue(), /manual edit/);
    await page.setViewportSize({ width: 390, height: 844 });
    await dictateChange();
    assert.ok(await page.locator('.dialog-footer').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.locator('#detail-dialog').screenshot({ path: 'artifacts/ehr-voice-phone-' + language + '.png' });
    await page.locator('[data-voice-apply]').click();
    assert.ok(await page.locator('[data-voice-edit]').isVisible());
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.equal(await page.locator('[data-history-field="0"]').inputValue(), 'Morning headache');
    assert.ok((await body.inputValue()).includes(addition));
    assert.match(await body.inputValue(), /Fictional history with a manual edit/);
    assert.equal(await page.locator('[data-history-use]').count(), 0);
    assert.equal(await page.locator('[data-history-field="3"]').inputValue(), 'Fictional family history');
    // The second pass can reuse the first signed account from this admission.
    assert.equal(await page.locator('[data-history-field="4"]').inputValue(), language === 'en' ? 'Earlier social' : 'Fictional social history');
    assert.doesNotMatch(await body.inputValue(), /Old complaint|Old exam/);
    await page.locator('#note-copy-reviewed').check();
    await historyEditor(4).fill('Fictional social history');
    assert.match(await body.inputValue(), /Fictional social history/);
    for (const width of [390, 820, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.locator('#note-form').evaluate(el => el.scrollWidth <= el.clientWidth + 1), language + ' history at ' + width);
    }
    await page.locator('#detail-dialog').screenshot({ path: 'artifacts/ehr-anamnesis-' + language + '.png' });
    await page.locator('[data-note-save-final]').click();
    await page.locator('#detail-dialog[open]').waitFor({ state: 'detached' });
    for (const width of [1280, 820, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await page.locator('#chat-log').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      if (width === 390) await page.locator('#chat-panel').screenshot({ path: 'artifacts/ehr-visit-' + language + '.png' });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    const closeReview = async () => {
      await page.locator('#detail-dialog .close-button').click();
      if (await page.locator('#detail-dialog[open]').count()) await page.locator('#detail-dialog .close-button').click();
      await page.locator('#detail-dialog[open]').waitFor({ state: 'detached' });
    };
    await review.locator('[data-review="medicine"]').click();
    assert.equal(await page.locator('#rx-form').getAttribute('data-home'), 'true');
    assert.equal(await page.locator('#rx-source').inputValue(), 'Patient');
    assert.equal(await page.locator('#rx-dose').inputValue(), '500 mg');
    assert.equal(await page.locator('#rx-frequency').inputValue(), '');
    await closeReview();
    await review.locator('[data-review="diagnosis"]').click();
    assert.equal(await page.locator('#dx-code').inputValue(), 'G43.9');
    assert.equal(await page.locator('#dx-certainty').inputValue(), 'Suspected');
    await closeReview();
    assert.equal(await review.locator('.visit-proposal').evaluate(el => el.open), false);
    await review.locator('.visit-proposal > summary').click();
    assert.ok(await review.locator('[data-review="note"]').isHidden());
    await page.locator('#chat-clear').click();
    await page.locator('#chat-start-visit').click();
    assert.equal(await page.locator('#visit-kind').inputValue(), 'clinical', 'The same department already has a history');
    await page.locator('#visit-back').click();
    await page.locator('#chat-minimise').click();
    await page.locator('.care-nav [data-care="chart"]').click();
    const family = page.locator('#chart-family-social');
    assert.equal(await family.evaluate(el => el.open), false);
    await family.locator('summary').click();
    assert.match(await family.innerText(), /Fictional family history/);
    assert.match(await family.innerText(), /Fictional social history/);
    await family.locator('summary').click();
    await page.locator('#chart-illness-history summary').click();
    assert.match(await page.locator('#chart-illness-history').innerText(), /Fictional history/);
    const sourceLinks = page.locator('#chart-illness-history [data-note]');
    assert.equal(await sourceLinks.count(), language === 'en' ? 1 : 2);
    await sourceLinks.first().click();
    assert.match(await page.locator('#detail-dialog').innerText(), /Fictional social history/);
    await closeReview();
    const visits = page.locator('#chart-visit-history');
    if (!await visits.evaluate(el => el.open)) await visits.locator('summary').first().click();
    await visits.locator('[data-encounter="visit-july"]').click();
    await page.locator('#chat-launcher').click();
    await page.locator('#chat-start-visit').click();
    assert.equal(await page.locator('#visit-kind').inputValue(), 'outpatient');
    await page.locator('#visit-back').click();
    await page.locator('#chat-minimise').click();
  }
  assert.deepEqual(errors, []);
  console.log('Dictation: hidden without a speech model, toolbar icons, transcription through the server, input events, visit consent, live translation, permission and credit errors, cleanup, unsupported browser, assistant visit review and history carry-forward passed.');
} finally {
  releaseTranslation?.();
  await browser?.close();
  openai.close();
  if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  assert.equal(path.dirname(directory), path.resolve(tmpdir()));
  await removeTestSite(directory);
}
