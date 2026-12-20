import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { clickChartControl } from './browser-ehr-controls.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  const errors = [], id = 'DEMO-2048', medicine = 'home-maya-amlodipine';
  const base = url + '/api/ehr/';
  const headers = { 'X-Demo-Role': 'clinician' };
  const chart = data => data.records.find(record => record.patient.id === id);
  const author = await browser.newPage({ locale: 'en-GB' });
  const editor = await browser.newPage({ locale: 'et-EE', viewport: { width: 1024, height: 900 } });
  for (const [page, userId] of [[author, 'demo-andres'], [editor, 'demo-siim']]) {
    page.on('pageerror', error => errors.push(error.message));
    const login = await page.request.post(base + 'session/id-card', { data: { userId } });
    assert.equal(login.status(), 200);
    const access = await page.request.post(base + 'patients/' + id + '/access', { data: { reason: { kind: 'treatment' } } });
    assert.equal(access.status(), 200);
  }
  const parts = { diagnosisIds: [], labIds: [], imagingIds: [], sign: false };
  const created = await author.request.post(base + 'discharge-documents', { headers, data: {
    ...parts, patientId: id, encounterId: 'current', kind: 'epicrisis', sections: { course: 'Original fictional course.' },
  } });
  assert.equal(created.status(), 200, await created.text());
  const doc = chart(await created.json()).dischargeDocuments.find(item => item.kind === 'epicrisis' && !item.external);
  const route = base + 'discharge-documents/' + doc.id;
  await editor.goto(url);
  const patients = editor.locator('.workarea-nav [data-care="patients"]').first();
  await editor.locator('.user-menu').waitFor();
  if (!await patients.isVisible()) await editor.locator('[data-action="open-sidebar"]').click();
  await patients.click();
  await clickChartControl(editor.locator('[data-patient-scope="all"]'));
  await editor.locator('[data-patient="' + id + '"]').first().click();
  await editor.locator('.care-nav [data-care="chart"]').click();
  await clickChartControl(editor.locator('[data-epi-open="' + doc.id + '"]').first());
  await editor.locator('[data-epi-edit]').click();
  await editor.locator('[data-epi-tab="documentation"]').click();
  const type = (section, value) => editor.locator('#epi-section-' + section).evaluate((area, text) => {
    area.value = text;
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await type('course', 'Second clinician course.');
  await type('recommendations', 'Second clinician recommendation.');
  const first = await author.request.put(route, { headers, data: { ...parts, expectedVersion: 1,
    sections: { course: 'First clinician course.', treatment: 'First clinician treatment.' } } });
  assert.equal(first.status(), 200);
  const save = async (control, path, status) => {
    const next = editor.waitForResponse(reply => reply.url() === path && reply.request().method() === 'PUT');
    await editor.locator(control).click();
    const response = await next;
    assert.equal(response.status(), status, await response.text());
    return response.json();
  };
  const draft = '[data-epi-save="draft"]';
  await save(draft, route, 409);
  const panel = editor.locator('[data-epi-conflict]');
  await panel.locator('[data-apply-review]').click();
  assert.equal(await panel.locator('[role="alert"]').isVisible(), true);
  assert.equal(await editor.locator('#epi-section-course').inputValue(), 'Second clinician course.');
  // Typing after the conflict must invalidate a choice made against older text.
  await panel.locator('[value="saved"]').check();
  await type('course', 'Second clinician course, revised during review.');
  await panel.locator('[data-apply-review]').click();
  assert.match(await panel.innerText(), /revised during review/);
  assert.equal(await panel.locator('input:checked').count(), 0);
  await panel.locator('[value="mine"]').check();
  await panel.locator('[data-apply-review]').click();
  assert.match(await editor.locator('#epi-section-treatment').inputValue(), /First clinician treatment/);
  const again = await author.request.put(route, { headers, data: { ...parts, expectedVersion: 2,
    sections: { course: 'First clinician course.', treatment: 'Updated treatment during review.' } } });
  assert.equal(again.status(), 200);
  await save(draft, route, 409);
  await panel.locator('[data-apply-review]').click();
  const merged = chart(await save(draft, route, 200)).dischargeDocuments.find(item => item.id === doc.id);
  assert.equal(merged.version, 4);
  assert.match(merged.sections.course, /revised during review/);
  assert.match(merged.sections.recommendations, /Second clinician recommendation/);
  assert.match(merged.sections.treatment, /Updated treatment during review/);
  // A saved draft reopens at the same section so editing can continue.
  await editor.locator('#detail-dialog:not([aria-busy]) #epi-form').waitFor();
  await editor.keyboard.press('Escape');
  await editor.locator('#epi-form').waitFor({ state: 'hidden' });
  if (await editor.locator('#detail-dialog[open]').count()) await editor.keyboard.press('Escape');
  await editor.locator('.care-nav [data-care="medications"]').click();
  await editor.locator('[data-med-view="list"]').click();
  await editor.locator('[data-home-med="' + medicine + '"]:visible').first().click();
  await editor.locator('[data-change-home]').click();
  await editor.locator('#rx-indication').fill('Second fictional indication');
  await editor.locator('#rx-home-change-reason').fill('Fictional review');
  const path = base + 'home-medications/' + medicine;
  const changed = await author.request.put(path, { headers, data: {
    expectedVersion: 1, patientId: id, drugId: 'amlodipine', dose: '10 mg', route: 'Oral',
    frequency: 'Once daily', source: 'Prescription centre', indication: 'Hypertension', changeReason: 'Fictional change',
  } });
  assert.equal(changed.status(), 200, await changed.text());
  const rx = 'button[form="rx-form"]';
  await save(rx, path, 409);
  const comparison = editor.locator('[data-medicine-conflict]');
  assert.match(await comparison.innerText(), /10 mg/);
  await comparison.locator('button').click();
  await comparison.waitFor({ state: 'hidden' });
  assert.equal(await editor.locator('#rx-indication').inputValue(), 'Second fictional indication');
  await editor.locator('#rx-dose').fill('10 mg');
  const final = chart(await save(rx, path, 200)).homeMedications.find(item => item.id === medicine);
  assert.equal(final.version, 3);
  assert.equal(final.dose, '10 mg');
  assert.equal(final.indication, 'Second fictional indication');
  if (await editor.locator('#detail-dialog[open]').count()) await editor.keyboard.press('Escape');
  await editor.locator('[data-med="med-amlodipine"]:visible').first().click();
  await editor.locator('[data-edit-med-field="indication"]').click();
  await editor.locator('#edit-indication').fill('Fictional inpatient change');
  const hospital = base + 'medications/med-amlodipine';
  const pause = await author.request.post(hospital + '/pause', { headers, data: { reason: 'Fictional hold' } });
  assert.equal(pause.status(), 200);
  const inline = '[data-edit-med-save]';
  await save(inline, hospital, 409);
  assert.match(await comparison.innerText(), /Fictional hold/);
  const resume = await author.request.post(hospital + '/resume', { headers, data: {} });
  assert.equal(resume.status(), 200);
  await comparison.locator('button').click();
  await comparison.waitFor({ state: 'hidden' });
  await save(inline, hospital, 409);
  await comparison.locator('button').click();
  await comparison.waitFor({ state: 'hidden' });
  assert.equal(await editor.locator('#edit-indication').inputValue(), 'Fictional inpatient change');
  const updated = chart(await save(inline, hospital, 200)).medications.find(item => item.replaces === 'med-amlodipine');
  assert.equal(updated.indication, 'Fictional inpatient change');
  assert.deepEqual(errors, []);
});
