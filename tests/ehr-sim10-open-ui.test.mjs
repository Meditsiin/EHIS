// Open UI findings from the SIM10 hip-fracture simulation (docs/ehr-sim10-hip-fracture.md): F145, F155, F170, F192.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEhrApi } from '../server/ehr-api.mjs';
import { demoPassword } from '../server/ehr-security.mjs';
import { reviewSummary } from '../ehr/lab-results.js';
import { noSlotsHint } from '../ehr/outpatient.js';
import { pendingAnswer } from '../ehr/referrals.js';
import { rehabResponsible } from '../ehr/specialties.js';
import { staff } from '../ehr/care-teams.js';

const person = id => staff.find(item => item.id === id);

test('F155: the review summary has the latest and previous key results and the latest recorded ECG', () => {
  const now = '2026-12-04T10:30:00+02:00';
  const record = {
    observations: [
      { id: 'hb-1', testId: 'hb', value: 118, time: '2026-12-02T08:00:00+02:00' },
      { id: 'hb-2', testId: 'hb', value: 104, time: '2026-12-04T08:00:00+02:00' },
      { id: 'hb-future', testId: 'hb', value: 90, time: '2026-12-05T08:00:00+02:00' },
      { id: 'k-1', testId: 'potassium', value: 5.6, time: '2026-12-03T08:00:00+02:00' },
      { id: 'alt-1', testId: 'alt', value: 40, time: '2026-12-03T08:00:00+02:00' },
    ],
    events: [
      { id: 'service-1', label: 'ECG', status: 'Done', time: '2026-12-02T09:00:00+02:00', detail: 'Sinus rhythm · 74/min · Mari Kask', result: 'Normal ECG.' },
      { id: 'service-2', label: 'ECG', status: 'Done', time: '2026-12-03T09:00:00+02:00', doneAt: '2026-12-03T09:20:00+02:00', detail: 'Atrial fibrillation · 112/min · Mari Kask', result: 'New AF.' },
      { id: 'service-3', label: 'ECG', status: 'Ordered', time: '2026-12-04T09:00:00+02:00', detail: 'Requested' },
      { id: 'service-4', label: 'ECG', status: 'Done', time: '2026-12-04T09:00:00+02:00', detail: 'Done · Routine' },
    ],
  };
  const summary = reviewSummary(record, now);
  assert.deepEqual(summary.labs.map(row => [row.testId, row.latest.id, row.previous?.id ?? null]), [['hb', 'hb-2', 'hb-1'], ['potassium', 'k-1', null]], 'key analytes only, in a fixed order, never a future value');
  assert.equal(summary.ecg.id, 'service-2', 'the newest ECG with a recorded interpretation');
  assert.deepEqual(reviewSummary({}, now), { labs: [], ecg: null });
});

test('F192: when no slots are free, the hint names where slot templates are opened and links there for those allowed', () => {
  const allowed = noSlotsHint(person('demo-eleri'));
  assert.match(allowed, /Outpatient schedule → More → Open slots/);
  assert.match(allowed, /data-op-open="template"/);
  assert.doesNotMatch(noSlotsHint(person('demo-jaana')), /data-op-open/, 'a nurse books but does not open slots');
});

test('F145: an unsigned answer note shows as the referral’s pending answer', () => {
  const referral = { id: 'REF-1' };
  assert.equal(pendingAnswer(referral, [{ id: 'N1', pendingReferralId: 'REF-2', status: 'Draft' }]), null);
  assert.equal(pendingAnswer(referral, [{ id: 'N1', pendingReferralId: 'REF-1', status: 'Voided' }]), null);
  assert.equal(pendingAnswer(referral, [{ id: 'N1', pendingReferralId: 'REF-1', status: 'Draft' }]).id, 'N1');
  assert.equal(pendingAnswer(referral, [{ id: 'N2', pendingReferralId: 'REF-1', status: 'Awaiting signature' }]).id, 'N2');
});

test('F170: a new rehabilitation plan is owned by its author when allowed, else by the stay’s responsible clinician', () => {
  const record = { encounters: [{ id: 'old', status: 'Finished', responsibleUserId: 'demo-andres' }, { id: 'now', status: 'Active', responsibleUserId: 'demo-mart' }] };
  assert.equal(rehabResponsible(person('demo-katrin'), record), 'demo-katrin');
  assert.equal(rehabResponsible(person('demo-rasmus'), record), 'demo-rasmus');
  assert.equal(rehabResponsible(person('demo-jaana'), record), 'demo-mart', 'a nurse cannot own the plan');
  assert.equal(rehabResponsible(person('demo-jaana'), { encounters: [] }), null);
});

test('F145: a resident’s referral answer countersigned by a doctor who is not a recipient answers the referral', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ehr-sim10-open-'));
  const api = createEhrApi({ databasePath: path.join(directory, 'ehr') });
  const server = http.createServer(async (req, res) => { if (!await api.handle(req, res)) res.writeHead(404).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function as(userId) {
    let cookie;
    const request = async (route, method = 'GET', body) => {
      const response = await fetch(origin + '/api/ehr' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'clinician', ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: response.status, data: await response.json() };
    };
    assert.equal((await request('/session', 'POST', { userId, password: demoPassword })).status, 200);
    return request;
  }
  try {
    const [andres, rasmus, siim] = [await as('demo-andres'), await as('demo-rasmus'), await as('demo-siim')];
    let response = await andres('/referrals', 'POST', { patientId: 'DEMO-2048', encounterId: 'current', targetType: 'colleague', targetId: 'demo-rasmus', priority: 'Routine', question: 'Please review the anticoagulation.' });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const referralId = response.data.referrals.find(item => item.requesterId === 'demo-andres' && item.targetId === 'demo-rasmus').id;
    response = await rasmus('/notes', 'POST', { patientId: 'DEMO-2048', encounterId: 'current', kind: 'consultation', body: 'Continue apixaban.', referralId });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const note = response.data.records.find(item => item.patient.id === 'DEMO-2048').notes.find(item => item.pendingReferralId === referralId);
    assert.equal(note.status, 'Awaiting signature');
    assert.equal(response.data.referrals.find(item => item.id === referralId).status, 'Requested', 'not answered before the countersignature');
    response = await siim(`/notes/${note.id}/sign`, 'POST', { expectedVersion: note.version });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.referrals.find(item => item.id === referralId).status, 'Answered');
  } finally {
    await new Promise(resolve => server.close(resolve));
    api.close();
    await rm(directory, { recursive: true, force: true });
  }
});
