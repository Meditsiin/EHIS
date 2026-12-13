import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startEhr } from '../scripts/clinical-review/harness.mjs';
import { reviewRows } from '../server/ehr-outside-review.mjs';
import { outsideView } from '../ehr/outside-records.js';
import { setLanguage } from '../ehr/i18n.js';

test('review keeps source identities separate and applies document and field visibility before presentation', () => {
  const rows = [
    { origin: 'one', table: 'notes', key: ['1'], data: { id: '1', kind: 'clinical', title: 'Private', body: 'Private text' } },
    { origin: 'two', table: 'notes', key: ['1'], data: { id: '1', kind: 'nursing', title: 'Round', body: 'Stable', authorId: 'nurse' } },
    { origin: 'two', table: 'vitals', key: ['2'], data: { values: { weight: 71, heartRate: 69 } } },
    { origin: 'two', table: 'patients', key: ['3'], data: { personalCode: '99000002048', name: 'Fictional patient' } },
  ];
  const user = { role: 'doctor', documentAccess: { clinical: 'none' }, fieldAccess: { weightKg: 'none' } };
  const view = reviewRows(user, rows, { clinical: true });
  assert.deepEqual(view.map(row => row.data), [{ title: 'Round', body: 'Stable' }, { values: { heartRate: 69 } }, {}]);
  assert.equal(reviewRows(user, rows).length, 3);
  assert.equal(view[0].origin, 'two');
  assert.equal(rows[1].data.authorId, 'nurse');
});

test('a quarantined hospital is visibly separate and has no request action in either language', () => {
  const hospital = { id: 'peer', name: 'Hospital A', quarantined: true, quarantinedAt: Date.now() };
  const view = { holders: [hospital], sources: [{ ...hospital, requestedAt: Date.now() }], rows: [
    { origin: 'peer', table: 'notes', key: ['NOTE-7'], data: { time: '2026-01-03T11:00:00Z', body: 'Outside note' } },
  ] };
  try {
    for (const language of ['en', 'et']) {
      setLanguage(language);
      const html = outsideView(view);
      assert.match(html, language === 'et' ? /Andmevahetus on peatatud/ : /Exchange suspended/);
      assert.match(html, /Hospital A/);
      assert.match(html, /NOTE-7/);
      assert.match(html, /Outside note/);
      assert.doesNotMatch(html, /data-outside-request/);
    }
  } finally { setLanguage('en'); }
  assert.match(outsideView({ holders: [], sources: [{ ...hospital, quarantined: false, lastError: 'offline' }] }), /may be out of date/);
});

test('local-only mode keeps prior copies available for review without offering new requests', () => {
  const peer = { id: 'foreign', name: 'Fictional Hospital B' };
  const overview = { holders: [peer], sources: [{ ...peer, requestedAt: Date.now() }] };
  assert.match(outsideView(overview), /data-outside-request/);
  try {
    for (const language of ['en', 'et']) {
      setLanguage(language);
      const held = { ...overview, exchangeHeld: true };
      assert.match(outsideView(held), language === 'et' ? /kohalikus režiimis/ : /local-only mode/);
      assert.match(outsideView(held), /data-outside-action="review"/);
      assert.doesNotMatch(outsideView(held), /data-outside-request/);
      const reviewed = outsideView({ ...held, rows: [{ origin: peer.id, table: 'notes', key: ['NOTE-8'], data: { body: 'Prior copy' } }] });
      assert.match(reviewed, /Prior copy/);
      assert.doesNotMatch(reviewed, /data-outside-request/);
    }
  } finally { setLanguage('en'); }
});

test('during a partner outage and quarantine local sign-in, patient chart, notes and orders work independently', async t => {
  const original = process.env.EHR_LOCATOR_KEY;
  process.env.EHR_LOCATOR_KEY = randomUUID();
  t.after(() => { if (original === undefined) delete process.env.EHR_LOCATOR_KEY; else process.env.EHR_LOCATOR_KEY = original; });
  const local = await startEhr();
  t.after(local.close);
  const partner = await startEhr();
  let online = true;
  t.after(async () => { if (online) await partner.close(); });
  const call = client => async (path, body) => {
    const { status, data } = await client(path, body ? 'POST' : 'GET', body);
    assert.equal(status, 200, path + ' ' + data?.error);
    return data;
  };
  const here = call(local.client()), there = call(partner.client()), patientId = 'DEMO-2048';
  const chart = workspace => workspace.records.find(record => record.patient.id === patientId);
  const note = { patientId, encounterId: 'current', kind: 'clinical', body: 'Partner note only' };
  const remoteId = (await there('/admin/sync')).identity.id;
  await there('/notes', note);
  await here('/admin/sync/peers', { id: remoteId, name: 'Partner', url: partner.origin });
  await there('/admin/sync/peers', { id: (await here('/admin/sync')).identity.id, name: 'Local', url: local.origin });
  await here('/ops/jobs/sync/run', {});
  const path = '/patients/' + patientId + '/outside-records';
  const request = await here(path + '?review=1', { reason: { kind: 'consultation' } });
  assert.equal(request.results[0]?.status, 'received');
  assert.ok(request.rows.some(item => item.origin === remoteId && item.data.body === note.body));
  await partner.close();
  online = false;
  await here('/ops/jobs/sync/run', {});
  const overview = await here(path + '?overview=1');
  assert.equal(overview.rows, undefined);
  assert.ok(overview.sources[0].lastError);
  await here('/admin/sync/peers/' + remoteId + '/quarantine', { reference: 'Incident-1' });
  const clinician = call(local.client());
  const external = await clinician(path + '?review=1');
  assert.equal(external.sources[0].quarantined, true);
  assert.ok(external.rows.some(item => item.origin === remoteId && item.data.body === note.body));
  const initial = chart(await clinician('/workspace'));
  assert.equal(initial.hasOutsideSources, true);
  assert.ok(!initial.notes.some(item => item.body === note.body));
  const localBody = 'Local note during partner isolation';
  await clinician('/notes', { ...note, body: localBody });
  await clinician('/orders', { patientId, panelId: 'liver', timing: 'tomorrow', priority: 'routine' });
  const after = await clinician('/workspace');
  assert.ok(chart(after).notes.some(item => item.body === localBody));
  assert.ok(after.orders.some(item => item.patientId === patientId && item.panelId === 'liver'));
});
