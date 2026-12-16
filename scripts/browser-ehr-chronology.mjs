import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import assert from 'node:assert/strict';
import { demoPassword } from '../server/ehr-security.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  const errors = [];
  async function person(userId) {
    const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(() => localStorage.setItem('ehis.language', 'en'));
    const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message));
    assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } })).status(), 200);
    return page;
  }
  const doctor = await person('demo-andres'), colleague = await person('demo-siim');
  const post = async (route, body) => {
    const response = await doctor.request.post(url + '/api/ehr/' + route, { headers: { 'X-Demo-Role': 'clinician' }, data: body });
    const data = await response.json(); assert.equal(response.status(), 200, JSON.stringify(data)); return data;
  };
  const source = 'Original assessment: left ankle pain.', corrected = 'Corrected assessment: right ankle pain.', reason = 'Corrected the documented side after review.';
  let data = await post('notes', { patientId: 'DEMO-2048', encounterId: 'current', kind: 'clinical', body: source });
  const note = data.records.find(record => record.patient.id === 'DEMO-2048').notes.find(item => item.body === source);
  await post('notes', { patientId: 'DEMO-2048', encounterId: 'previous', kind: 'clinical', body: 'Prior encounter only.' });
  const draftText = 'Discarded draft for reader regression.';
  const withDraft = await post('notes', { patientId: 'DEMO-2048', encounterId: 'current', kind: 'clinical', body: draftText, status: 'Draft' });
  const draft = withDraft.records.find(record => record.patient.id === 'DEMO-2048').notes.find(item => item.body === draftText);
  await post(`notes/${draft.id}/void`, { expectedVersion: draft.version });
  async function chart(page) {
    await page.goto(url + '/'); await page.locator('.user-menu').waitFor();
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await page.locator('#patient-scope').selectOption('all');
    await page.locator('#patient-search').fill('Maya Bennett');
    await page.locator('[data-patient="DEMO-2048"]').first().click();
    if (await page.locator('#access-form').count()) { await page.locator('[name="access-reason"][value="treatment"]').check(); await page.locator('button[form="access-form"]').click(); await page.locator('#access-form').waitFor({ state: 'hidden' }); }
    await page.locator('.care-nav [data-care="chart"]').click();
  }
  const close = async page => { await page.locator('#detail-dialog .close-button').click(); await page.locator('#detail-dialog').waitFor({ state: 'hidden' }); };
  await chart(doctor);
  const discarded = doctor.locator(`[data-timeline-event="note-${draft.id}"]`);
  await discarded.locator('[data-timeline-toggle]').click();
  await discarded.locator('[data-care-event]').click();
  assert.match(await doctor.locator('.note-source-body').innerText(), /Entered in error/);
  assert.ok(!(await doctor.locator('#detail-dialog').innerText()).includes(draftText));
  await close(doctor);
  await discarded.locator('[data-timeline-toggle]').click();
  await doctor.locator('#chart-visit-history > summary').click();
  await doctor.locator('[data-encounter="previous"]').click();
  const visit = await doctor.locator('.chart-selected-visit').innerText();
  assert.match(visit, /September/);
  const sources = await doctor.locator('.chart-key-result').evaluateAll(buttons => buttons.map(button => button.dataset.keyResult));
  const observations = data.records.find(record => record.patient.id === 'DEMO-2048').observations;
  assert.ok(sources.length && sources.every(id => observations.find(item => item.id === id)?.encounterId === 'previous'));
  const [popup] = await Promise.all([doctor.context().waitForEvent('page'), doctor.locator('[data-pc-window]').click()]);
  assert.equal(await popup.locator('.chart-selected-visit').innerText(), visit);
  await popup.close();
  for (const tab of ['lab', 'imaging']) {
    await doctor.locator(`.care-nav [data-care="${tab}"]`).click();
    const compare = doctor.locator('[data-action="compare"]');
    await compare.click();
    assert.equal(await compare.getAttribute('aria-pressed'), 'true');
    await compare.click();
    await doctor.locator('.care-nav [data-care="chart"]').click();
    assert.equal(await doctor.locator('.chart-selected-visit').innerText(), visit);
  }
  await doctor.locator('[data-encounter="current"]').click();
  const eventId = data.records.find(record => record.patient.id === 'DEMO-2048').events.find(event => event.noteId === note.id).id;
  const filterLabels = {
    en: ['All events', 'Notes', 'Orders', 'Results', 'Procedures', 'Medications', 'Visits and transfers'],
    et: ['Kõik sündmused', 'Kanded', 'Tellimused', 'Tulemused', 'Protseduurid', 'Ravimid', 'Visiidid ja üleviimised'],
  };
  for (const language of ['en', 'et']) {
    await doctor.locator('.user-menu').click();
    await doctor.locator('#profile-language').selectOption(language);
    await close(doctor);
    assert.equal(await doctor.locator('html').getAttribute('lang'), language);
    const history = observations.filter(item => item.testId === (language === 'en' ? 'hb' : 'creatinine')).sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
    const [latest, previous] = history.filter(item => item.encounterId === 'current');
    for (const width of [1440, 1024, 390]) {
      await doctor.setViewportSize({ width, height: 1000 });
      const key = doctor.locator(`[data-key-result="${latest.id}"]`);
      const visits = doctor.locator('#chart-visit-history');
      if (!await visits.evaluate(node => node.open)) await visits.locator('summary').first().click();
      const inset = await visits.evaluate(node => node.querySelector('[data-action="encounter-filters"]').getBoundingClientRect().left - node.getBoundingClientRect().left);
      assert.ok(inset >= 15 && inset <= 17, `${language}/${width}: visit filters align with the panel inset`);
      assert.equal((await key.innerText()).replace(/\s/g, ''), language === 'en' ? 'Hb120↗' : 'Kreatiniin72↘');
      assert.ok((await key.getAttribute('title')).includes((language === 'en' ? 'Previous: ' : 'Eelmine: ') + previous.value));
      await key.click();
      const trend = doctor.locator('#detail-dialog .trend-svg');
      await trend.waitFor();
      const points = await trend.locator('circle').evaluateAll(nodes => nodes.map(node => [node.dataset.source, node.cx.baseVal.value]));
      assert.deepEqual(points.map(([id]) => id), history.map(row => row.id), 'Trend includes earlier visits, newest first');
      assert.ok(points[0][1] < points.at(-1)[1], 'The newest point is on the left');
      assert.ok(await doctor.locator('#detail-dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await doctor.locator('#detail-dialog').screenshot({ path: `artifacts/ehr-lab-trend-${language}-${width}.png` });
      if (width === 390) {
        await doctor.locator('.trend-samples summary').click();
        await doctor.locator('.trend-samples button').last().click();
        assert.ok((await doctor.locator('.source-details').innerText()).includes(history.at(-1).id));
      }
      await close(doctor);
      await doctor.locator('.chart-key-results').screenshot({ path: `artifacts/ehr-key-results-${language}-${width}.png` });
      const filters = doctor.locator('.timeline-filters [data-event-filter]');
      assert.deepEqual(await filters.allTextContents(), filterLabels[language], `${language}/${width}: every category label follows the selected language`);
      assert.equal(await doctor.locator('#timeline-specialty').count(), 0, 'The redundant specialty/location filter is removed');
      const layout = await doctor.locator('.timeline-filters .event-filters').evaluate(element => {
        const bounds = element.getBoundingClientRect();
        return { width: element.clientWidth, contentWidth: element.scrollWidth, left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom,
          buttons: [...element.querySelectorAll('button')].map(button => { const item = button.getBoundingClientRect(); return { left: item.left, right: item.right, top: item.top, bottom: item.bottom, clipped: button.scrollWidth > button.clientWidth + 1 }; }) };
      });
      assert.ok(layout.contentWidth <= layout.width + 1, `${language}/${width}: event filters have no horizontal scrollbar`);
      assert.ok(layout.buttons.every(button => button.left >= layout.left - 1 && button.right <= layout.right + 1 && button.top >= layout.top - 1 && button.bottom <= layout.bottom + 1), `${language}/${width}: every filter fits within the toolbar`);
      assert.ok(layout.buttons.every(button => !button.clipped), `${language}/${width}: every category label is fully visible`);
      if (width === 390) assert.ok(layout.buttons.some(button => button.top > layout.buttons[0].top + 1), `${language}/${width}: filters wrap into visible rows on a phone`);
      for (const category of ['all', 'notes', 'orders', 'results', 'procedures', 'medications', 'encounters']) {
        const filter = doctor.locator(`[data-event-filter="${category}"]`);
        await filter.click();
        assert.equal(await filter.getAttribute('aria-pressed'), 'true', `${language}/${width}: ${category} remains usable`);
      }
      await doctor.locator('[data-event-filter="notes"]').click();
      const row = doctor.locator(`[data-timeline-event="${eventId}"]`), toggle = row.locator('[data-timeline-toggle]');
      const bounds = await toggle.evaluate(button => ({
        width: button.getBoundingClientRect().width, height: button.getBoundingClientRect().height,
        cardWidth: button.parentElement.getBoundingClientRect().width,
      }));
      assert.ok(Math.abs(bounds.width - bounds.cardWidth) <= 1 && bounds.height >= 44, `${language}/${width}: the full header is a touch-sized expansion target ${JSON.stringify(bounds)}`);
      assert.equal(await row.locator('.chronology-toggle').count(), 0, 'There is no separate plus/close toggle');
      assert.equal(await toggle.locator('.event-description').isVisible(), true, 'Collapsed rows show a useful summary');
      const summary = await toggle.locator('.event-description').innerText();
      assert.ok(summary.includes(note.author) && summary.includes(source), 'Note summaries identify the author and preview the recorded text');
      assert.equal(await toggle.locator('.badge').isVisible(), true, 'Status remains visible without expanding');
      assert.equal(await toggle.evaluate(button => button.scrollWidth <= button.clientWidth), true, 'Header content fits without horizontal scrolling');
      const header = await toggle.innerText();
      if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click();
      const chevron = await toggle.evaluate(button => ({ content: getComputedStyle(button, '::after').content, transform: getComputedStyle(button, '::after').transform }));
      assert.notEqual(chevron.content, 'none', 'The header has a visible expansion indicator');
      assert.equal(await row.locator('.chronology-metadata').isVisible(), false);
      assert.equal(await row.locator('[data-care-event]').isVisible(), false);
      await toggle.locator('.event-title').click();
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      assert.equal(await row.locator('.chronology-detail').isVisible(), true);
      assert.equal(await row.locator('.chronology-detail').getAttribute('id'), await toggle.getAttribute('aria-controls'));
      assert.ok((await row.locator('.chronology-metadata').innerText()).includes(note.author), 'Expansion preserves the author');
      assert.notEqual(await toggle.evaluate(button => getComputedStyle(button, '::after').transform), chevron.transform, 'The chevron changes direction on expansion');
      assert.equal(await toggle.locator('.badge').isVisible(), true, 'Expansion preserves the status');
      assert.equal(await toggle.innerText(), header, 'Expansion preserves the header and its accessible name');
      assert.equal(await doctor.locator('dialog[open]').count(), 0, 'Clicking the title expands inline');
      await row.locator('.chronology-metadata').click();
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true', 'Reading card data does not collapse the entry');
      await toggle.focus();
      await toggle.press('Enter');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert.equal(await row.locator('.chronology-detail').isVisible(), false);
      await toggle.press('Space');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true', 'Space expands the same native button');
      assert.equal(await row.locator('.chronology-detail').isVisible(), true);
      const viewport = width === 390 ? 'mobile' : width === 1024 ? 'tablet' : 'desktop';
      await doctor.screenshot({ path: `artifacts/ehr-chronology-${language}-${viewport}.png` });
      await toggle.click({ position: { x: bounds.width - 8, y: bounds.height / 2 } });
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'The edge of the header also collapses the entry');
      await doctor.locator('[data-event-filter="all"]').click();
      await doctor.locator('.events-panel').scrollIntoViewIfNeeded();
      await doctor.screenshot({ path: `artifacts/ehr-chronology-overview-${language}-${viewport}.png` });
      assert.equal(await doctor.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `${language}/${width}: page has no horizontal overflow`);
    }
  }
  await doctor.setViewportSize({ width: 1440, height: 1000 });
  await doctor.locator('.user-menu').click(); await doctor.locator('#profile-language').selectOption('en'); await close(doctor);
  const event = doctor.locator(`[data-timeline-event="${eventId}"]`);
  await event.locator('[data-timeline-toggle]').click();
  await event.locator('[data-care-event]').click();
  assert.ok((await doctor.locator('#detail-dialog').innerText()).includes(source), 'Manage entry keeps access to additional note workflows');
  assert.equal(await doctor.locator('[data-note-move]').isVisible(), true, 'Manage entry provides the move action beyond the inline reader');
  await close(doctor);
  assert.equal(await event.locator('[data-care-event]').evaluate(button => button === document.activeElement), true, 'Closing details returns focus to the source action');
  assert.equal(await event.locator('.chronology-detail').isVisible(), true);
  assert.ok((await event.locator('.chronology-detail').innerText()).includes(source));
  assert.equal(await doctor.locator('dialog[open]').count(), 0, 'Inline expansion leaves the chronology in view');
  assert.equal((await doctor.locator('.events-panel').innerText()).includes('Prior encounter only.'), false, 'The encounter filter stays authoritative');
  await doctor.locator('[data-event-filter="results"]').click();
  assert.ok(await doctor.locator('.chronology-event').count());
  assert.equal(await doctor.locator(`[data-timeline-event="${eventId}"]`).count(), 0, 'Event type filters exclude notes from results');
  await doctor.locator('[data-event-filter="notes"]').click();
  await event.locator('[data-note-correct]').click();
  assert.equal(await doctor.locator('#change-reason').isVisible(), true, 'Correction rationale is visible even under the optional organization policy');
  await doctor.locator('.rich-text-editor:has(#note-body) .rich-text-surface').fill(corrected);
  await doctor.locator('#change-reason').fill(reason);
  const saved = doctor.waitForResponse(response => response.url().endsWith('/api/ehr/notes/' + note.id) && response.request().method() === 'PUT');
  await doctor.locator('[data-note-save-final]').click(); assert.equal((await saved).status(), 200);
  await doctor.locator('#note-form').waitFor({ state: 'hidden' });
  await doctor.locator(`[data-note-review="${note.id}"]`).click();
  await doctor.locator('.note-revision-meta').first().waitFor();
  assert.ok((await doctor.locator('#detail-dialog').innerText()).includes(reason));
  const revision = doctor.locator('.revision-item').first();
  await revision.getByText('Before correction', { exact: true }).click();
  assert.ok((await revision.innerText()).includes(source)); assert.ok((await revision.innerText()).includes(corrected));
  assert.ok((await revision.innerText()).includes('Andres Mägi'));
  await close(doctor);
  await doctor.locator(`[data-note-append="${note.id}"]`).click();
  await doctor.locator('#addendum-body').fill('Follow-up addendum: symptoms discussed with the patient.');
  const appended = doctor.waitForResponse(response => response.url().endsWith('/api/ehr/notes/' + note.id + '/addendum') && response.request().method() === 'POST');
  await doctor.locator('[form="note-addendum-form"]').click(); assert.equal((await appended).status(), 200);
  await doctor.locator('.note-addenda').waitFor();
  data = await (await doctor.request.get(url + '/api/ehr/workspace')).json();
  const record = data.records.find(record => record.patient.id === 'DEMO-2048');
  assert.equal(record.notes.find(item => item.id === note.id).version, 2, 'An addendum never rewrites the corrected original');
  assert.ok(record.notes.some(item => item.addendumTo === note.id));
  await close(doctor);

  // An amendment while the review is open must preserve the comment and require a fresh review.
  data = await post('orders', { patientId: 'DEMO-2048', encounterId: 'current', testIds: ['crp'], timing: 'now', priority: 'routine' });
  const order = data.orders.at(-1), workId = `order:DEMO-2048:${order.id}`;
  await post('staff', { id: workId, patientId: 'DEMO-2048', role: 'laboratory', status: 'Collected' });
  const laboratory = await person('demo-anneli');
  const labPost = async (route, body) => {
    const response = await laboratory.request.post(url + '/api/ehr/' + route, { headers: { 'X-Demo-Role': 'laboratory' }, data: body });
    const data = await response.json(); assert.equal(response.status(), 200, JSON.stringify(data)); return data;
  };
  for (const status of ['Specimen received', 'In progress']) await labPost('staff', { id: workId, patientId: 'DEMO-2048', role: 'laboratory', status });
  const resultRoute = 'lab-results/' + encodeURIComponent(workId);
  data = await labPost(resultRoute + '/release', { patientId: 'DEMO-2048', values: { crp: 4 }, expectedVersion: 0 });
  const version = data.labResults.find(row => row.id === workId).version;
  await chart(doctor);
  await doctor.locator('.workarea-nav [data-care="patients"]').click();
  await doctor.locator(`[data-clinical-work="result:DEMO-2048:${workId}"]`).last().click();
  const confirmation = doctor.locator('[data-acknowledge-confirm]');
  assert.equal(await confirmation.getAttribute('data-acknowledge-version'), String(version));
  await doctor.locator('.rich-text-editor:has(#acknowledge-comment) .rich-text-surface').fill('Comment kept during result amendment.');
  data = await labPost(resultRoute + '/amend', { patientId: 'DEMO-2048', values: { crp: 8 }, expectedVersion: version, reason: 'Corrected analytical value' });
  const amendedVersion = data.labResults.find(row => row.id === workId).version;
  let acknowledging = doctor.waitForResponse(response => response.url().endsWith('/api/ehr/acknowledgements') && response.request().method() === 'POST');
  await confirmation.click(); assert.equal((await acknowledging).status(), 409);
  await doctor.waitForFunction(() => document.querySelector('#detail-dialog')?.getAttribute('aria-busy') !== 'true');
  assert.equal(await doctor.locator('#acknowledge-comment').inputValue(), 'Comment kept during result amendment.');
  await doctor.locator('#detail-dialog .close-button').click();
  assert.match(await doctor.locator('#detail-dialog').innerText(), /Close again to discard/);
  assert.match(await doctor.locator('#detail-dialog .lab-result-detail .result-chip strong').first().innerText(), /^4\s+mg\/L/);
  await close(doctor);
  await doctor.locator('[data-event-filter="results"]').click();
  const resultEvent = doctor.locator(`[data-timeline-event="order-${order.id}"]`);
  assert.match(await resultEvent.locator('.event-description').innerText(), /CRP/, 'Released-result summaries name the tests');
  await resultEvent.locator('[data-timeline-toggle]').click();
  assert.equal(await doctor.locator(`[data-timeline-event="released-result-${workId}"]`).count(), 0, 'The released result appears only on its order');
  await resultEvent.locator('[data-acknowledge]').click();
  assert.equal(await confirmation.getAttribute('data-acknowledge-version'), String(amendedVersion), 'The next review uses refreshed workspace data without reloading the page');
  assert.match(await doctor.locator('#detail-dialog .lab-result-detail .result-chip strong').first().innerText(), /^8\s+mg\/L/);
  acknowledging = doctor.waitForResponse(response => response.url().endsWith('/api/ehr/acknowledgements') && response.request().method() === 'POST');
  await confirmation.click(); assert.equal((await acknowledging).status(), 200);
  await confirmation.waitFor({ state: 'hidden' });
  data = await (await doctor.request.get(url + '/api/ehr/workspace')).json();
  assert.ok(data.acknowledgements.some(row => row.sourceId === workId && row.sourceVersion === amendedVersion));

  await chart(colleague);
  await colleague.locator('[data-event-filter="notes"]').click();
  const colleagueEvent = colleague.locator(`[data-timeline-event="${eventId}"]`);
  await colleagueEvent.locator('[data-timeline-toggle]').click();
  await colleagueEvent.getByRole('button', { name: 'Open entry' }).click();
  assert.ok((await colleague.locator('.note-source-body').innerText()).includes(corrected));
  assert.equal(await colleague.locator('[data-edit-note]').count(), 0, 'Only the author can edit the note');
  await close(colleague);
  assert.ok((await colleagueEvent.locator('.note-addenda').innerText()).includes('Follow-up addendum: symptoms discussed with the patient.'), 'The inline reader includes linked addenda');
  assert.equal(await colleagueEvent.locator('[data-note-correct]').count(), 0, 'Another doctor cannot correct the original author’s note');
  assert.equal(await colleagueEvent.locator('[data-note-append]').count(), 1, 'An authorized colleague may add a separate addendum');
  // The stored upper limit is 153, while the catalogue uses 160. Check every patient-facing display.
  const hb = await post('orders', { patientId: 'DEMO-2048', encounterId: 'current', testIds: ['hb'], timing: 'now', priority: 'routine' });
  const hbWork = `order:DEMO-2048:${hb.orders.at(-1).id}`;
  await post('staff', { id: hbWork, patientId: 'DEMO-2048', role: 'laboratory', status: 'Collected' });
  for (const status of ['Specimen received', 'In progress']) await labPost('staff', { id: hbWork, patientId: 'DEMO-2048', role: 'laboratory', status });
  await labPost(`lab-results/${encodeURIComponent(hbWork)}/release`, { patientId: 'DEMO-2048', values: { hb: 155 }, notDone: hb.orders.at(-1).testIds.filter(id => id !== 'hb'), analyserId: 'sysmex', expectedVersion: 0 });
  await chart(doctor);
  const hbSource = `[data-source="${hbWork}:hb"]`;
  const keyResult = doctor.locator(`[data-key-result="${hbWork}:hb"]`);
  assert.match(await keyResult.innerText(), /155\s*↗\s*High/);
  await keyResult.click();
  await doctor.locator('#detail-dialog circle' + hbSource).press('Enter');
  assert.match(await doctor.locator('.source-details').innerText(), /117–153 g\/L/);
  await doctor.locator('#detail-dialog .dialog-back').click();
  await doctor.locator('#detail-dialog .trend-svg').waitFor();
  await close(doctor);
  await doctor.locator('.care-nav [data-care="lab"]').click();
  await doctor.locator('[data-action="lab-abnormal"]').click();
  assert.match(await doctor.locator('.lab-table .high ' + hbSource).innerText(), /155\s*↑/);
  await doctor.locator('[data-lab-trend="hb"]').click();
  assert.match(await doctor.locator('.lab-trend').innerText(), /Varies by sample/);
  assert.equal(await doctor.locator('.lab-trend svg rect').count(), 0, 'Mixed reference intervals do not share one shaded band');
  const checkLabOrder = async () => {
    await doctor.locator('.lab-trend circle').first().waitFor();
    const row = doctor.locator('.lab-table tr').filter({ has: doctor.locator('[data-lab-trend="hb"]') });
    const cells = await row.locator('[data-source]').evaluateAll(nodes => nodes.map(node => node.dataset.source));
    const ids = await doctor.locator('.lab-trend circle').evaluateAll(nodes => nodes.sort((a, b) => a.cx.baseVal.value - b.cx.baseVal.value).map(node => node.dataset.source));
    assert.deepEqual(ids, cells, 'Trend points and result cells agree from left to right');
    const spark = await row.locator('.lab-spark polyline').evaluate(line => Array.from(line.points, point => point.y));
    assert.equal(spark[0] < spark.at(-1), cells[0] === hbWork + ':hb', 'The sparkline puts the highest sample at the same end');
    return cells;
  };
  assert.equal((await checkLabOrder())[0], hbWork + ':hb');
  await doctor.locator('[data-action="lab-abnormal"]').click();
  await doctor.locator('[data-lab-trend="creatinine"]').click();
  const combined = doctor.locator('.lab-trend .plot-axis span');
  await combined.first().waitFor();
  assert.equal(await combined.count(), 2);
  assert.match(await combined.first().innerText(), /Dec/);
  assert.match(await combined.last().innerText(), /Nov/);
  await doctor.locator('[data-action="compare"]').click();
  const days = doctor.locator('.lab-trend .plot-axis span');
  assert.match(await days.last().innerText(), /^Day 1$/);
  const setting = await doctor.request.put(url + '/api/ehr/admin/settings/timelineDirection', { headers: { 'X-Demo-Role': 'clinician' }, data: { value: 'oldest' } });
  assert.equal(setting.status(), 200);
  await chart(doctor);
  await doctor.locator('.care-nav [data-care="lab"]').click();
  await doctor.locator('[data-lab-trend="hb"]').click();
  assert.equal((await checkLabOrder()).at(-1), hbWork + ':hb');
  await doctor.setViewportSize({ width: 390, height: 844 });
  await doctor.locator('.care-nav [data-care="chart"]').click();
  assert.equal(await doctor.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  assert.deepEqual(errors, []);
  console.log('Chronology expansion, filters, correction/history, addenda, note ownership and stale-result acknowledgement recovery passed.');
});
