import assert from 'node:assert/strict';
import { withEhrBrowser } from './browser-ehr-fixture.mjs';
import { clickChartControl, findPatient, schedulingTimeValues, selectSchedulingTime } from './browser-ehr-controls.mjs';
import { demoPassword } from '../server/ehr-security.mjs';

await withEhrBrowser(async ({ browser, url }) => {
  const errors = [], patient = 'DEMO-2048';
  async function person(userId, language) {
    const page = await browser.newPage({ hasTouch: true, timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 800 } });
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => { console.error(error); errors.push(error.message); });
    await page.addInitScript(lang => localStorage.setItem('ehis.language', lang), language);
    assert.equal((await page.request.post(url + '/api/ehr/session', { data: { userId, password: demoPassword } })).status(), 200);
    await page.goto(url);
    await page.locator('.user-menu').waitFor();
    return page;
  }
  async function nav(page, view) {
    const control = page.locator('.workarea-nav [data-care="' + view + '"]').first();
    await control.waitFor({ state: 'attached' });
    if (!await control.isVisible()) await page.locator('[data-action="open-sidebar"]').click();
    await control.click();
  }
  async function submit(page, selector, path) {
    const saved = page.waitForResponse(response => response.url().endsWith(path) && response.request().method() === 'POST');
    await page.locator(selector).click();
    const response = await saved;
    assert.equal(response.status(), 200);
    return response.json();
  }
  for (const language of ['en', 'et']) {
    const doctor = await person('demo-mart', language);
    await nav(doctor, 'theatre');
    await doctor.locator('[data-or-request]').click();
    for (const width of [390, 820, 1440]) {
      await doctor.setViewportSize({ width, height: 800 });
      const layout = await doctor.locator('dialog[open]').evaluate(dialog => {
        const bottom = id => dialog.querySelector(id).getBoundingClientRect().bottom;
        return { overflow: dialog.scrollWidth - dialog.clientWidth, gap: bottom('#or-encounter-search') - bottom('#or-patient-search') };
      });
      if (process.env.EHR_PREVIEW) await doctor.locator('dialog[open]').screenshot({ path: '.local-preview/procedure-' + language + '-' + width + '.png' });
      assert.ok(layout.overflow < 3);
      if (width > 780) assert.ok(Math.abs(layout.gap) < 4);
    }
    await doctor.locator('#or-patient-search').fill(patient);
    await doctor.locator('[data-choice-value="' + patient + '"]').click();
    await doctor.locator('#or-service-search').fill('CVC');
    await doctor.locator('[data-choice-value="cvc"]').click();
    assert.ok(await doctor.locator('#or-indication').isVisible());
    await doctor.locator('#or-service-search').fill('JEA10');
    await doctor.locator('[data-choice-value="ncsp-JEA10"]').click();
    assert.ok(await doctor.locator('#or-indication').isVisible());
    assert.ok(await doctor.locator('#or-diagnosis-search').isEnabled());
    assert.ok(!await doctor.locator('#or-urgency').isVisible());
    await doctor.locator('#or-priority').selectOption('Emergency');
    assert.ok(await doctor.locator('#or-urgency').isVisible());
    if (process.env.EHR_PREVIEW) await doctor.locator('dialog[open]').screenshot({ path: '.local-preview/procedure-' + language + '-operation.png' });
    await doctor.locator('#or-service-search').fill(language === 'en' ? 'gastroscopy' : 'gastroskoopia');
    await doctor.locator('[data-choice-value="service:services-gastroscopy"]').click();
    assert.equal(await doctor.locator('#or-indication').isVisible(), false);
    await doctor.locator('[form="or-request-form"]').click();
    await doctor.locator('#service-form').waitFor();
    assert.equal(await doctor.locator('#service-id').inputValue(), 'services-gastroscopy');
    assert.equal(await doctor.locator('#service-encounter').inputValue(), 'current');
    const times = await schedulingTimeValues(doctor, 'service-time');
    assert.ok(times.length > 1);
    await selectSchedulingTime(doctor, 'service-time', times[1]);
    assert.ok(await doctor.locator('#service-fields .study-medication-check [value=true]').isChecked());
    await doctor.locator('#service-fields .study-reported-dose summary').click();
    await doctor.locator('#service-medicine').fill('Demo home medicine');
    await doctor.locator('#service-dose-at').fill(language === 'et' ? '03.12.2026 19:23' : '03/12/2026 19:23');
    for (const width of [390, 820, 1440]) {
      await doctor.setViewportSize({ width, height: 800 });
      const fields = doctor.locator('#service-fields');
      assert.ok(await fields.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
      if (process.env.EHR_PREVIEW) {
        await fields.evaluate(node => node.scrollIntoView({ block: 'center' }));
        await fields.screenshot({ path: '.local-preview/med-check-' + language + '-' + width + '.png' });
      }
    }
    const data = await submit(doctor, '[form="service-form"]', '/service-orders');
    const order = data.serviceOrders.at(-1);
    assert.equal(order.patientId, patient);
    assert.equal(order.fields['Anticoagulant or antiplatelet medicine in use'], true);
    assert.equal(order.fields['Reported last dose at'], '2026-12-03T19:23');
    let puncture;
    assert.equal(order.plannedAt, times[1]);
    await doctor.locator('#service-form').waitFor({ state: 'detached' });
    for (const [width, query, id] of [[1440, language === 'en' ? 'pleural tap' : 'pleurapunktsioon', 'imaging-us-pleural'], [820, language === 'en' ? 'biopsy' : 'biopsia', 'imaging-ct-biopsy'], [390, language === 'en' ? 'colonoscopy' : 'koloskoopia', 'services-colonoscopy']]) {
      await doctor.setViewportSize({ width, height: 800 });
      await clickChartControl(doctor.locator('[data-orders="new"]').first());
      await doctor.locator('#catalogue-search').fill(query);
      const imaging = id.startsWith('imaging-'), key = (imaging ? 'imaging:' : 'service:') + id;
      await doctor.locator('[data-catalogue-item="' + key + '"]').click();
      assert.equal(await doctor.locator(imaging ? '#img-study' : '#service-id').inputValue(), id);
      assert.ok((await schedulingTimeValues(doctor, imaging ? 'img-slot-time' : 'service-time')).length);
      assert.equal(await doctor.locator('#or-request-form').count(), 0);
      if (imaging) {
        const picker = doctor.locator('[data-scheduling-time-id="img-slot-time"]');
        const starts = picker.locator('.study-square.free');
        const options = await schedulingTimeValues(doctor, 'img-slot-time');
        const at = options[1] || options[0];
        assert.equal(await starts.first().innerText(), '');
        assert.equal(await picker.locator('.in-range').count(), width === 1440 ? 9 : 12);
        if (width === 1440 && options.length > 13) {
          const across = picker.locator('button[data-scheduling-label*=":50–"]').first();
          await across.hover();
          assert.equal(await picker.locator('.in-range').count(), 9);
          assert.equal(await picker.locator('.study-hour:has(.in-range)').count(), 2);
          const preview = () => picker.evaluate(el => ({
            label: el.querySelector('[data-study-preview]').textContent,
            range: [...el.querySelectorAll('.in-range')].map(cell => [cell.dataset.minute, getComputedStyle(cell).backgroundColor]),
          }));
          const shown = await preview();
          assert.ok(shown.label.includes(await across.getAttribute('data-scheduling-label')));
          const box = await across.boundingBox();
          for (const dragging of [false, true]) {
            await across.hover();
            if (dragging) await doctor.mouse.down();
            await doctor.mouse.move(box.x + box.width + 1, box.y + box.height / 2);
            assert.deepEqual(await preview(), shown, 'Crossing a column gap keeps the preview still');
            await doctor.mouse.move(box.x + box.width / 2, box.y + box.height + 1);
            assert.deepEqual(await preview(), shown, 'Crossing a row gap keeps the preview still');
            if (dragging) await doctor.mouse.up();
          }
          await starts.nth(10).dragTo(starts.nth(12));
          assert.equal(await doctor.locator('#img-slot-time').inputValue(), options[12]);
          await starts.nth(12).press('ArrowRight');
          await doctor.keyboard.press('Enter');
          assert.equal(await doctor.locator('#img-slot-time').inputValue(), options[13]);
        }
        assert.match(await starts.first().getAttribute('aria-label'), /\d{2}:\d{2}–\d{2}:\d{2}/);
        if (width === 1440) {
          for (const w of [390, 820, 1440]) {
            await doctor.setViewportSize({ width: w, height: 800 });
            if (process.env.EHR_PREVIEW) await picker.screenshot({ path: '.local-preview/starts-' + language + '-' + w + '.png' });
            const stats = await picker.evaluate(el => {
              const row = el.querySelector('.study-square.free').parentElement;
              const times = [...row.querySelectorAll('button')];
              const squares = [...el.querySelectorAll('[data-minute]')].map(cell => cell.getBoundingClientRect());
              return { overflow: el.scrollWidth - el.clientWidth, height: row.offsetHeight,
                square: squares.every(rect => rect.width > 0 && rect.width <= 22 && Math.abs(rect.width - rect.height) < 0.1),
                clipped: times.some(item => item.scrollWidth > item.clientWidth + 1) };
            });
            assert.ok(stats.overflow < 3 && !stats.clipped, JSON.stringify(stats));
            assert.ok(stats.square && stats.height <= 22, JSON.stringify(stats));
          }
        }
        await selectSchedulingTime(doctor, 'img-slot-time', at);
        assert.ok((await picker.locator('[data-scheduling-selected]').innerText()).includes(await picker.locator('.free[aria-pressed=true]').getAttribute('data-scheduling-label')));
        assert.ok(await doctor.locator('#img-prerequisites .study-medication-check [value=true]').isChecked());
        if (await doctor.locator('#img-pregnancy').isVisible()) await doctor.locator('#img-pregnancy').selectOption({ index: 1 });
        await doctor.locator('.rich-text-editor:has(#img-question) .rich-text-surface').fill('Demo procedure');
        const result = await submit(doctor, '[form="img-form"]', '/imaging-orders');
        const study = result.imagingOrders.at(-1);
        assert.equal(study.studyId, id);
        assert.equal(study.fields['Anticoagulant or antiplatelet medicine in use'], true);
        if (width === 1440) puncture = study.id;
        assert.equal(study.scheduledAt, at);
        assert.equal(study.patientId, patient);
        assert.equal(result.orIcu.operations.length, data.orIcu.operations.length);
        await doctor.locator('#img-form').waitFor({ state: 'detached' });
      } else {
        const colon = doctor.locator('[data-scheduling-time-id="service-time"]');
        assert.equal(await colon.locator('[data-scheduling-choice="' + times[1] + '"]').count(), 0);
        assert.equal(await colon.locator('[data-scheduling-entry="' + order.id + '"]').count(), 6);
        const choice = colon.locator('button.study-square').nth(1);
        await choice.tap();
        assert.equal(await doctor.locator('#service-time').inputValue(), await choice.getAttribute('data-scheduling-choice'));
        assert.equal(await colon.locator('.in-range').count(), 12);
        await doctor.locator('dialog[open] .close-button').click();
      }
    }
    const nurse = await person('demo-jaana', language);
    await nav(nurse, 'patients');
    await findPatient(nurse, patient);
    const last = language === 'en' ? '21:07' : '21:26';
    const dose = await nurse.request.post(url + '/api/ehr/doses', { headers: { 'X-Demo-Role': 'clinician' }, data: {
      patientId: patient, medicationId: 'med-enoxaparin', action: 'given', elsewhere: 'Demo hospital', time: '2026-12-03T' + last + ':00+02:00',
    } });
    assert.equal(dose.status(), 200, (await dose.json()).error);
    const radiologist = await person('demo-indrek', language);
    assert.equal((await radiologist.request.post(url + '/api/ehr/patients/' + patient + '/access', { data: { reason: { kind: 'treatment' } } })).status(), 200);
    await radiologist.reload();
    await radiologist.locator('[data-staff-item="event:' + patient + ':imaging-' + puncture + '"]').click();
    assert.ok((await radiologist.locator('dialog[open] .study-medication-summary').innerText()).includes(last));
    await radiologist.close();
    await nurse.locator('.care-nav [data-care="nursing-care"]').click();
    const confirm = '[data-nu-fasting="' + order.id + '"]';
    const updated = await submit(nurse, confirm, '/service-orders/' + order.id + '/fasting');
    assert.equal(updated.serviceOrders.find(item => item.id === order.id).fasting.userId, 'demo-jaana');
    await doctor.setViewportSize({ width: 1440, height: 800 });
    await doctor.reload();
    await nav(doctor, 'patients');
    await findPatient(doctor, patient);
    await clickChartControl(doctor.locator('[data-orders="list"]').first());
    await doctor.locator('[data-order-detail="service|' + order.id + '"]').click();
    assert.match(await doctor.locator('dialog[open]').innerText(), /Jaana Ilves/);
    assert.ok((await doctor.locator('dialog[open] .study-medication-summary').innerText()).includes(last));
    assert.match(await doctor.locator('dialog[open]').innerText(), /19:23/);
    await nurse.locator('[data-or-tab-open="prep"][data-or-case="OP-MAYA-CHOLE"]').click();
    await nurse.locator('[data-oc-prepare="fasting"]').waitFor();
    const draft = nurse.locator('#oc-nurse-name');
    await nurse.locator('[data-oc-tab="plan"]').click();
    await draft.fill('Demo nurse');
    for (const width of [1440, 820, 390]) {
      await nurse.setViewportSize({ width, height: 700 });
      const tabs = nurse.locator('.or-case-tabs');
      await tabs.evaluate(node => node.scrollIntoView({ block: 'center' }));
      for (const key of ['plan', 'prep', 'assessment', 'times', 'anaesthesia', 'operation', 'recovery', 'summary', 'procedure', 'prep']) {
        const button = tabs.locator('[data-oc-tab="' + key + '"]');
        await button.scrollIntoViewIfNeeded();
        const before = await button.boundingBox();
        await button.click();
        const after = await button.boundingBox();
        if (key === 'plan') assert.equal(await draft.inputValue(), 'Demo nurse');
        assert.ok(Math.abs(before.y - after.y) < 5, JSON.stringify({ width, key, before, after }));
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
      }
    }
    const checkbox = '[data-oc-prepare="fasting"]';
    const done = !await nurse.locator(checkbox).isChecked();
    const prepared = await submit(nurse, checkbox, '/operations/OP-MAYA-CHOLE/prepare');
    assert.equal(Boolean(prepared.orIcu.operations.find(op => op.id === 'OP-MAYA-CHOLE').preparation.fasting), done);
    await nurse.locator('dialog[open] .close-button').click();
    await nav(nurse, 'tasks');
    await nurse.locator(confirm).waitFor();
    assert.match(await nurse.locator(confirm).locator('xpath=..').innerText(), /Jaana Ilves/);
    const undone = await submit(nurse, confirm, '/service-orders/' + order.id + '/fasting');
    assert.equal(undone.serviceOrders.find(item => item.id === order.id).fasting, null);
    console.log(language, 'procedure calendars, ward preparation and case tabs passed');
    await nurse.close();
    await doctor.close();
  }
  assert.deepEqual(errors, []);
});
