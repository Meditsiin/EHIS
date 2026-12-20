import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  const errors = [];
  async function person(userId, language = 'en') {
    const context = await browser.newContext({ locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(value => localStorage.setItem('ehis.language', value), language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    const response = await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } });
    assert.equal(response.status(), 200);
    await page.goto(url + '/');
    await page.locator('.user-menu').waitFor();
    return page;
  }
  async function chart(page) {
    await page.locator('.workarea-nav [data-care="patients"]').click();
    await clickChartControl(page.locator('[data-patient-scope="all"]'));
    await page.locator('[data-patient="DEMO-2048"]').first().click();
    if (await page.locator('#access-form').count()) {
      await page.locator('[name="access-reason"][value="treatment"]').check();
      await page.locator('button[form="access-form"]').click();
      await page.locator('#access-form').waitFor({ state: 'hidden' });
    }
    await page.locator('.care-nav [data-care="documentation"]').click();
  }
  async function openNote(page, id) {
    await chart(page);
    await page.locator('[data-action="document-filters"]').click();
    await page.locator('#document-kind').selectOption('all');
    await page.locator('#document-encounter').selectOption('all');
    return page.locator(`[data-note="${id}"]`).first();
  }
  async function change(page, control) {
    const pending = page.waitForResponse(response => /\/api\/ehr\/notes(?:\/|$)/.test(response.url()) && ['POST', 'PUT'].includes(response.request().method()));
    await control.click();
    const response = await pending;
    assert.equal(response.status(), 200, await response.text());
    return response.json();
  }
  async function dialogActions(page, actions = []) {
    const detail = page.locator('#detail-dialog');
    await detail.waitFor();
    assert.equal(await detail.locator('.dialog-header .close-button').count(), 1, 'The header keeps its dismiss button');
    assert.equal(await detail.locator('.dialog-footer').getByRole('button', { name: /^(Close|Sulge)$/ }).count(), 0, 'Event details have no duplicate Close/Sulge button');
    assert.equal(await detail.locator('.dialog-footer:empty').count(), 0, 'Removing Close does not leave an empty footer');
    for (const selector of actions) assert.equal(await detail.locator(selector).isVisible(), true, `The detail keeps ${selector}`);
    return detail;
  }
  const noteIn = (data, id) => data.records.find(record => record.patient.id === 'DEMO-2048').notes.find(note => note.id === id);
  const resident = await person('demo-rasmus');
  const doctor = await person('demo-andres');
  const student = await person('demo-kai', 'et');
  const nurse = await person('demo-jaana');

  const doctorEt = await person('demo-andres', 'et');
  for (const page of [doctor, doctorEt]) {
    await chart(page);
    await page.locator('.care-nav [data-care="chart"]').click();
    const opener = page.locator('.chart-pending [data-care-event="event-gastroscopy"]');
    await opener.click();
    const detail = await dialogActions(page, ['[data-history]', '[data-action="save-event"]']);
    const cancel = detail.locator('.dialog-footer').getByRole('button', { name: /^(Cancel|Loobu)$/ });
    assert.equal(await cancel.isVisible(), true, 'Editable event cards retain Cancel');
    await cancel.click();
    await detail.waitFor({ state: 'hidden' });
    assert.equal(await opener.evaluate(node => node === document.activeElement), true, 'Dismissal returns focus to the pending item');
    assert.equal(await page.locator('.events-panel [data-timeline-event="event-gastroscopy"]').count(), 0, 'Open work is listed once');
    for (const id of ['event-admission', 'event-initial-lab', 'event-ultrasound', 'event-review']) {
      const toggle = page.locator(`.events-panel [data-timeline-toggle="${id}"]`);
      const summary = page.locator(`.events-panel [data-timeline-event="${id}"] .event-description`);
      if (await toggle.getAttribute('aria-expanded') !== 'true') assert.equal(await summary.isVisible(), true, 'Collapsed events retain a useful summary');
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
      const event = page.locator(`[data-timeline-event="${id}"]`), body = event.locator('.chronology-detail');
      assert.equal(await body.isVisible(), true, 'The complete event opens inline');
      assert.equal(await page.locator('dialog[open]').count(), 0, 'Expanding an event keeps the chronology in view');
      if (id === 'event-review') assert.equal(await event.locator('[data-care-event]').isVisible(), true, 'A readable note can also open in the full reader');
      else assert.equal(await event.locator('[data-care-event]').count(), 0, 'Complete inline records have no duplicate details dialog');
      if (id === 'event-admission') assert.match(await body.innerText(), /4B.*12/s);
      if (id === 'event-initial-lab') assert.ok(await body.locator('.result-chip').count() >= 3, 'Laboratory values are available inline');
      if (id === 'event-ultrasound') assert.equal(await body.locator('.report-card .report-block').count(), 3, 'The complete imaging report is available inline');
      if (id === 'event-review') assert.ok((await body.locator('.chronology-body').innerText()).length > 100, 'The complete clinical note is available inline');
    }
    const groupToggle = page.locator('.events-panel [data-medication-day]').first();
    const groupSummary = page.locator('.events-panel [data-timeline-event]').filter({ has: page.locator('[data-medication-day]') }).first().locator(':scope > .event-description');
    if (await groupToggle.getAttribute('aria-expanded') !== 'true') assert.equal(await groupSummary.isVisible(), true, 'Grouped medicine names remain visible before expansion');
    if (await groupToggle.getAttribute('aria-expanded') !== 'true') await groupToggle.click();
    const group = page.locator(`[data-timeline-event="${await groupToggle.getAttribute('data-timeline-toggle')}"]`);
    assert.equal(await group.locator('.chronology-detail').isVisible(), true, 'Grouped medication changes expand inline');
    assert.equal(await page.locator('dialog[open]').count(), 0, 'Expanding medication changes keeps the chronology in view');
    const medicationOpener = group.locator('[data-care-event]').first();
    await medicationOpener.click();
    const medicationDetail = await dialogActions(page);
    assert.equal(await medicationDetail.locator('[data-med-detail]').isVisible(), true, 'A grouped medicine still opens its medication record');
    await page.mouse.click(1, 1);
    await medicationDetail.waitFor({ state: 'hidden' });
    assert.equal(await medicationOpener.evaluate(node => node === document.activeElement), true, 'Dismissal returns focus to the grouped medicine');
    await clickChartControl(page.locator('[data-encounter="all"]'));
    await clickChartControl(page.locator('[data-epi-open="ext-maya-2024"]'));
    const document = await dialogActions(page, ['[data-epi-print=""]']);
    await page.mouse.click(1, 1);
    await document.waitFor({ state: 'hidden' });
  }
  await doctorEt.context().close();

  for (const page of [resident, student]) {
    const opener = await openNote(page, 'note-round'), detail = page.locator('#detail-dialog');
    await opener.click();
    assert.equal(await detail.locator('.dialog-footer').count(), 0, 'A read-only entry has no empty footer or duplicate Close button');
    await detail.locator('.note-source-body').click();
    await detail.locator('#dialog-title').click();
    const bounds = await detail.boundingBox();
    await page.mouse.click(bounds.x + .5, bounds.y + bounds.height / 2);
    assert.equal(await detail.isVisible(), true, 'Clicks inside the text, header and dialog border keep the entry open');
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(1, 1);
    await page.mouse.up();
    assert.equal(await detail.isVisible(), true, 'Selecting text and releasing outside does not dismiss the entry');
    await page.mouse.click(1, 1);
    await detail.waitFor({ state: 'hidden' });
    assert.equal(await opener.evaluate(node => node === document.activeElement), true, 'Outside dismissal restores focus to the entry');
    for (const close of ['button', 'Escape', 'mobile outside']) {
      if (close === 'mobile outside') await page.setViewportSize({ width: 390, height: 844 });
      await opener.click();
      assert.equal(await detail.locator('.dialog-footer [data-action="close-dialog"]').count(), 0);
      if (close === 'button') await detail.locator('.close-button').click();
      else if (close === 'Escape') await page.keyboard.press('Escape');
      else await page.mouse.click(1, 1);
      await detail.waitFor({ state: 'hidden' });
      assert.equal(await opener.evaluate(node => node === document.activeElement), true);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }

  await chart(resident);
  await resident.locator('[data-action="new-document"]').first().click();
  await resident.locator('#note-kind').selectOption('clinical');
  const surface = resident.locator('.rich-text-editor:has(#note-body) .rich-text-surface');
  await surface.fill('Unsaved text for outside dismissal.');
  await resident.mouse.click(1, 1);
  assert.equal(await resident.locator('#note-form').isVisible(), true, 'The first outside click preserves an unsaved entry');
  assert.match(await resident.locator('#note-error').innerText(), /unsaved text/i);
  await resident.mouse.click(1, 1);
  await resident.locator('#detail-dialog').waitFor({ state: 'hidden' });
  await resident.locator('[data-action="new-document"]').first().click();
  await resident.locator('#note-kind').selectOption('clinical');
  await surface.fill('');
  await resident.locator('[data-note-save-draft]').click();
  assert.match(await resident.locator('#note-error').innerText(), /Write something before saving a draft/);
  await surface.fill('Draft assessment for review.');
  let releaseSave, draftData;
  const saveReleased = new Promise(resolve => { releaseSave = resolve; });
  await resident.route('**/api/ehr/notes', async route => { await saveReleased; await route.continue(); });
  try {
    const requested = resident.waitForRequest(request => request.url().endsWith('/api/ehr/notes') && request.method() === 'POST');
    const savingDraft = change(resident, resident.locator('[data-note-save-draft]'));
    await requested;
    await resident.mouse.click(1, 1);
    assert.equal(await resident.locator('#note-form').isVisible(), true, 'Outside clicks cannot dismiss an entry while it saves');
    releaseSave();
    draftData = await savingDraft;
  } finally {
    releaseSave();
    await resident.unroute('**/api/ehr/notes');
  }
  assert.equal(draftData.record.patient.id, 'DEMO-2048');
  assert.equal(draftData.records, undefined, 'A draft save only returns its own chart');
  const draft = draftData.record.notes.findLast(note => note.authorId === 'demo-rasmus' && note.status === 'Draft');
  assert.ok(draft, 'The draft was saved');
  assert.equal(draft.body, 'Draft assessment for review.');
  await resident.reload();
  let row = await openNote(resident, draft.id);
  assert.match(await row.innerText(), /Draft/i);
  await resident.setViewportSize({ width: 390, height: 844 });
  assert.ok(await row.locator('.document-summary>.badge').evaluate(badge => {
    const box = badge.getBoundingClientRect(), parent = badge.parentElement.getBoundingClientRect();
    return box.left >= parent.left && box.right <= parent.right && badge.scrollWidth <= badge.clientWidth;
  }), 'Draft status stays visible on a narrow screen');
  await resident.setViewportSize({ width: 1440, height: 1000 });
  await row.click();
  assert.match(await resident.locator('#detail-dialog').innerText(), /Draft/i);
  await dialogActions(resident, [`[data-edit-note="${draft.id}"]`, `[data-note-history="${draft.id}"]`]);
  const back = resident.locator('#detail-dialog [data-action="dialog-back"]');
  await resident.locator(`[data-note-history="${draft.id}"]`).click();
  await resident.locator('.revision-list').waitFor();
  await back.click();
  assert.equal(await back.count(), 0, 'Loaded revisions replace the loading card');
  await resident.locator(`[data-edit-note="${draft.id}"]`).click();
  await surface.fill('Unsaved edit before going back.');
  await back.click();
  assert.match(await resident.locator('#note-error').innerText(), /unsaved text/i);
  await back.click();
  assert.equal(await back.count(), 0);
  assert.ok(await resident.locator(`[data-edit-note="${draft.id}"]`).isVisible());
  for (const page of [doctor, student, nurse]) {
    await page.reload();
    row = await openNote(page, draft.id);
    await row.click();
    assert.equal(await page.locator('#detail-dialog .dialog-footer [data-action="close-dialog"]').count(), 0, 'Draft details keep their actions without a duplicate Close button');
    assert.equal(await page.locator(`[data-edit-note="${draft.id}"]`).count(), 0, 'Another user cannot edit the draft');
    assert.equal(await page.locator(`[data-sign-note="${draft.id}"]`).count(), 0, 'Drafts cannot be signed');
    await page.locator('#detail-dialog [data-action="close-dialog"]').first().click();
  }
  await resident.locator(`[data-edit-note="${draft.id}"]`).click();
  await resident.locator('.rich-text-editor:has(#note-body) .rich-text-surface').fill(Array(45).fill('Resident assessment and treatment plan. Symptoms, observations and follow-up reviewed with the care team.').join('\n\n'));
  const final = noteIn(await change(resident, resident.locator('[data-note-save-final]')), draft.id);
  assert.equal(final.status, 'Awaiting signature');
  assert.equal(final.authorId, 'demo-rasmus');
  for (const page of [resident, student]) {
    await page.reload();
    const opener = await openNote(page, draft.id);
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await opener.click();
      const card = await dialogActions(page, ['[data-note-history]']);
      assert.ok(await card.evaluate(node => { node.scrollTop = node.scrollHeight; return node.scrollTop; }) > 100, 'The long note actually scrolls');
      const close = await card.locator('.close-button').evaluate(button => {
        const box = button.getBoundingClientRect(), dialog = button.closest('dialog').getBoundingClientRect();
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        return { x, y, visible: box.left >= Math.max(0, dialog.left) && box.right <= Math.min(innerWidth, dialog.right) && box.top >= Math.max(0, dialog.top) && box.bottom <= Math.min(innerHeight, dialog.bottom), topmost: button.contains(document.elementFromPoint(x, y)) };
      });
      assert.equal(close.visible, true, 'The close X stays inside the visible card after scrolling to the bottom');
      assert.equal(close.topmost, true, 'The close X stays above the scrolled content');
      await page.mouse.click(close.x, close.y);
      await card.waitFor({ state: 'hidden' });
      assert.equal(await opener.evaluate(node => node === document.activeElement), true, 'The scrolled close X dismisses the card and restores focus');
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await resident.reload();
  row = await openNote(resident, draft.id);
  assert.match(await row.innerText(), /Awaiting signature/i);
  await row.click();
  assert.match(await resident.locator('#detail-dialog').innerText(), /Awaiting signature/i);
  assert.equal(await resident.locator(`[data-sign-note="${draft.id}"]`).count(), 0);
  for (const page of [student, nurse]) {
    await page.reload();
    row = await openNote(page, draft.id);
    await row.click();
    assert.equal(await page.locator(`[data-sign-note="${draft.id}"]`).count(), 0, 'Only doctors can countersign');
  }
  await doctor.reload();
  row = await openNote(doctor, draft.id);
  assert.match(await row.innerText(), /Awaiting signature/i);
  await row.click();
  assert.match(await doctor.locator('#detail-dialog').innerText(), /Awaiting signature/i);
  const signed = noteIn(await change(doctor, doctor.locator(`[data-sign-note="${draft.id}"]`)), draft.id);
  assert.equal(signed.status, 'Signed');
  assert.equal(signed.authorId, final.authorId);
  assert.equal(signed.author, final.author);
  assert.equal(signed.signedById, 'demo-andres');
  assert.ok(signed.signedBy && Number.isFinite(Date.parse(signed.signedAt)));
  await doctor.reload();
  row = await openNote(doctor, draft.id);
  await row.click();
  const detail = await doctor.locator('#detail-dialog').innerText();
  assert.ok(detail.includes(signed.author), 'Original author is shown');
  assert.ok(detail.includes(signed.signedBy), 'Countersigner is shown');
  const signedTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(signed.signedAt));
  assert.ok(detail.includes(signedTime), 'Countersignature time is shown');
  assert.match(detail, /Signed/i);
  await student.locator('#detail-dialog [data-action="close-dialog"]').first().click();
  await chart(student);
  await student.locator('[data-action="new-document"]').first().click();
  assert.equal(await student.locator('[data-note-save-draft]').innerText(), 'Salvesta mustand');
  assert.equal(await student.locator('[data-note-save-final]').innerText(), 'Saada allkirjastamiseks');
  await student.locator('.rich-text-editor:has(#note-body) .rich-text-surface').fill('Student assessment for supervisor review.');
  const studentData = await change(student, student.locator('[data-note-save-final]'));
  assert.equal(studentData.record.patient.id, 'DEMO-2048');
  const studentNote = studentData.record.notes.findLast(note => note.authorId === 'demo-kai');
  assert.equal(studentNote.status, 'Awaiting signature');
  row = await openNote(student, studentNote.id);
  assert.match(await row.innerText(), /Allkirja ootel/);
  assert.match(await row.getAttribute('aria-label'), /Allkirja ootel/);
  await doctor.reload();
  row = await openNote(doctor, studentNote.id);
  await row.click();
  const studentSigned = noteIn(await change(doctor, doctor.locator(`[data-sign-note="${studentNote.id}"]`)), studentNote.id);
  assert.equal(studentSigned.authorId, 'demo-kai');
  assert.equal(studentSigned.signedById, 'demo-andres');
  assert.equal(studentSigned.status, 'Signed');

  await nurse.reload();
  await chart(nurse);
  await nurse.locator('.care-nav [data-care="nursing-care"]').click();
  await nurse.locator('[data-nu-tab="handover"]').click();
  await nurse.locator('[data-nu-summary="handover"]').click();
  await nurse.locator('.rich-text-editor:has(#nu-summary-text) .rich-text-surface').fill('Nursing handover still being prepared.');
  const nursingData = await change(nurse, nurse.locator('[data-nu-summary-draft]'));
  assert.equal(nursingData.record.patient.id, 'DEMO-2048');
  const nursingDraft = nursingData.record.notes.findLast(note => note.authorId === 'demo-jaana');
  assert.equal(nursingDraft.status, 'Draft');
  assert.equal(nursingDraft.kind, 'nursing');
  await nurse.reload();
  row = await openNote(nurse, nursingDraft.id);
  assert.match(await row.innerText(), /Draft/i);
  await row.click();
  await nurse.locator(`[data-edit-note="${nursingDraft.id}"]`).click();
  const nursingFinal = noteIn(await change(nurse, nurse.locator('[data-note-save-final]')), nursingDraft.id);
  assert.equal(nursingFinal.status, 'Signed');
  assert.equal(nursingFinal.authorId, 'demo-jaana');
  await doctor.reload();
  await chart(doctor);
  await doctor.locator('.care-nav [data-care="chart"]').click();
  await clickChartControl(doctor.locator('[data-epi-new="epicrisis"]'));
  await doctor.locator('[data-epi-tab="documentation"]').click();
  // The medicines are the home medication list itself: shown, not typed; a save copies the list as it is then.
  assert.equal(await doctor.locator('#epi-section-medications').count(), 0, 'No text field for the medicines');
  assert.match(await doctor.locator('[data-epi-panel="documentation"]').innerText(), /Amlodipine 5 mg/);
  const hold = await doctor.request.post(url + '/api/ehr/medications/med-amlodipine/pause', { headers: { 'X-Demo-Role': 'clinician' }, data: { reason: 'Pending attending review' } });
  assert.equal(hold.status(), 200, await hold.text());
  const saving = doctor.waitForResponse(response => response.url().includes('/api/ehr/discharge-documents') && response.request().method() === 'POST');
  await doctor.locator('[data-epi-save="draft"]').click();
  const savedDocument = await saving;
  assert.equal(savedDocument.status(), 200, await savedDocument.text());
  const documentData = await savedDocument.json();
  assert.ok(documentData.records.find(record => record.patient.id === 'DEMO-2048').dischargeDocuments.some(doc => doc.status === 'Draft' && doc.medications.some(row => /Amlodipine/.test(row.name) && row.holdReason === 'Pending attending review')));

  // The live clock advances between the warning and a deliberate second save.
  const clock = await (await doctor.request.get(url + '/api/ehr/clock')).json();
  const live = await doctor.request.put(url + '/api/ehr/admin/clock', { data: { mode: 'live', expectedVersion: clock.version } });
  assert.equal(live.status(), 200);
  await doctor.reload();
  await chart(doctor);
  await doctor.locator('[data-action="new-document"]').first().click();
  const encounterId = (await live.json()).clock.now.startsWith('2026-09') ? 'visit-july' : 'previous';
  await doctor.locator('#note-encounter').selectOption(encounterId);
  const text = 'Late documentation of a previous encounter.';
  await doctor.locator('.rich-text-editor:has(#note-body) .rich-text-surface').fill(text);
  const sign = doctor.locator('[data-note-save-final]');
  await sign.click();
  assert.match(await doctor.locator('#note-error').innerText(), /outside this encounter/);
  const late = await change(doctor, sign);
  const entry = late.record.notes.find(note => note.body === text);
  assert.equal(entry.encounterId, encounterId);
  assert.equal(entry.status, 'Signed');
  assert.equal(entry.eventTime, undefined, 'Confirming the warning retains server time');
  assert.deepEqual(errors, []);
  console.log('PASS EN/ET event summaries and full inline records, additional workflow actions without duplicate Close, visible clickable close X after long-note scrolling on desktop/mobile, note dismissal, unsaved and pending-save guards, drafts, countersignatures, nursing handover drafts and discharge field refresh/undo browser workflows');
});
