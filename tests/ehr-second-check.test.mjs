// The bedside second checker confirms in the dose dialog with an access card tap, or Smart-ID or ID-card (demo stand-ins), instead of a password.
// The confirmation is a single-use token bound to the checker and the signed-in user. All data is fictional.
import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { tallinnDate } from '../ehr/model.js';

const maya = 'DEMO-2048';
// A once-only PCC dose that needs a second check; returns a saver for the dose.
async function doubleCheckedDose(doctor) {
  const { versions } = (await doctor('/workspace')).data.medication.config;
  await doctor('/medication/config/formulary', 'POST', { items: { pcc: { restricted: false, inStock: true, instructions: '', doubleCheck: true } }, expectedVersion: versions.formulary });
  const response = await doctor('/medications', 'POST', { patientId: maya, drugId: 'pcc', route: 'IV', dose: '1000 RÜ', frequency: 'Once', indication: 'Anticoagulant reversal' });
  assert.equal(response.status, 200, response.data.error);
  const pcc = response.data.records.find(item => item.patient.id === maya).medications.filter(item => item.drugId === 'pcc').at(-1);
  const slot = `${pcc.id}@${tallinnDate(pcc.start)}T${new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(pcc.start))}`;
  return (as, extra) => as('/doses', 'POST', { patientId: maya, medicationId: pcc.id, doseId: slot, action: 'given', time: pcc.start, batch: 'OC2701A', ...extra });
}

test('a second checker confirms a double-checked dose with Smart-ID or ID-card instead of a password', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana'), other = await app.as('demo-eleri');
    const { versions } = (await doctor('/workspace')).data.medication.config;
    assert.equal((await doctor('/medication/config/formulary', 'POST', { items: { pcc: { restricted: false, inStock: true, instructions: '', doubleCheck: true } }, expectedVersion: versions.formulary })).status, 200);
    const prescribe = async () => {
      const response = await doctor('/medications', 'POST', { patientId: maya, drugId: 'pcc', route: 'IV', dose: '1000 RÜ', frequency: 'Once', indication: 'Anticoagulant reversal' });
      assert.equal(response.status, 200, response.data.error);
      const pcc = response.data.records.find(item => item.patient.id === maya).medications.filter(item => item.drugId === 'pcc').at(-1);
      const slot = `${pcc.id}@${tallinnDate(pcc.start)}T${new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(pcc.start))}`;
      return (as, extra) => as('/doses', 'POST', { patientId: maya, medicationId: pcc.id, doseId: slot, action: 'given', time: pcc.start, batch: 'OC2701A', ...extra });
    };
    const check = body => nurse('/second-check', 'POST', body);

    assert.equal((await check({ checkerId: 'demo-jaana', method: 'smart-id' })).status, 400, 'not your own second check');
    assert.equal((await check({ checkerId: 'demo-andres', method: 'password' })).status, 400);
    assert.equal((await check({ checkerId: 'demo-kai', method: 'id-card' })).status, 409, 'a revoked certificate is refused');
    // Smart-ID: a challenge with a verification code, then the checker confirms it on their phone.
    // Refused confirmations count towards the checker's sign-in lock, so these use another colleague.
    let challenge = (await check({ checkerId: 'demo-siim', method: 'smart-id' })).data;
    assert.match(challenge.verificationCode, /^\d{4}$/);
    const confirm = (as, extra = {}) => as('/second-check', 'POST', { checkerId: 'demo-siim', method: 'smart-id', challengeId: challenge.challengeId, verificationCode: challenge.verificationCode, confirmed: true, ...extra });
    assert.equal((await confirm(nurse, { verificationCode: '----' })).status, 409, 'wrong code');
    assert.equal((await confirm(nurse)).status, 409, 'a challenge is single-use');
    challenge = (await check({ checkerId: 'demo-siim', method: 'smart-id' })).data;
    assert.equal((await confirm(other)).status, 409, 'bound to the user who asked');
    challenge = (await check({ checkerId: 'demo-andres', method: 'smart-id' })).data;
    let response = await check({ checkerId: 'demo-andres', method: 'smart-id', challengeId: challenge.challengeId, verificationCode: challenge.verificationCode, confirmed: true });
    assert.equal(response.status, 200, response.data.error);
    const token = response.data.secondCheckToken;

    const first = await prescribe();
    response = await first(nurse, { secondCheckerId: 'demo-eleri', secondCheckToken: token });
    assert.equal(response.status, 409, 'a confirmation by one checker cannot be used for another');
    response = await first(other, { secondCheckerId: 'demo-andres', secondCheckToken: token });
    assert.equal(response.status, 409, 'nor by another signed-in user');
    assert.match(response.data.error, /expired or was already used/);
    response = await first(nurse, { secondCheckerId: 'demo-andres', secondCheckToken: token });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.records.find(item => item.patient.id === maya).doseRecords.at(-1).secondChecker.id, 'demo-andres');

    const second = await prescribe();
    assert.equal((await second(nurse, { secondCheckerId: 'demo-andres', secondCheckToken: token })).status, 409, 'single-use');
    response = await check({ checkerId: 'demo-andres', method: 'id-card' });
    assert.equal(response.status, 200, response.data.error);
    response = await second(nurse, { secondCheckerId: 'demo-andres', secondCheckToken: response.data.secondCheckToken });
    assert.equal(response.status, 200, response.data.error);

    const events = (await doctor('/admin/audit?types=security')).data.entries;
    assert.ok(events.some(entry => entry.action === 'secondCheck.confirmed' && entry.account === 'demo-andres' && entry.userId === 'demo-jaana' && entry.signInMethod === 'id-card'), 'the confirmation is audited');
    assert.ok(events.some(entry => entry.action === 'signin.failed' && entry.account === 'demo-kai' && entry.requestedBy === 'demo-jaana'), 'a refusal is audited');
  } finally { await app.close(); }
});

test('an access card tap chooses and confirms the second checker; unknown, blocked, own and mismatched cards are refused', async () => {
  const app = await fixture();
  try {
    const admin = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
    // An administrator registers, replaces and blocks a card; only a hash is kept and the change is audited.
    const register = (id, cardNumber) => admin(`/admin/users/${id}/card`, 'PUT', { cardNumber });
    assert.equal((await nurse('/admin/users/demo-eleri/card', 'PUT', { cardNumber: '04A1B2C3' })).status, 403);
    assert.equal((await register('demo-eleri', 'x')).status, 400);
    assert.equal((await register('demo-eleri', '04:A1:B2:C3')).status, 200);
    assert.equal((await register('demo-siim', '04a1b2c3')).status, 409, 'one card, one account');
    assert.equal((await register('demo-jaana', '04D4E5F6')).status, 200);
    assert.equal((await register('demo-siim', '0499AA00')).status, 200);
    assert.equal((await register('demo-siim', '0411BB22')).status, 200, 'a new card replaces the old one');
    assert.equal((await admin('/admin/users/demo-siim/card/block', 'POST', {})).status, 200);
    assert.equal((await admin('/admin/users/demo-siim/card/block', 'POST', {})).status, 409);
    assert.equal((await register('demo-eleri', '0411BB22')).status, 409, 'a blocked card is not registered again');
    const actions = (await admin('/admin/audit?types=user')).data.entries.map(entry => entry.action);
    for (const action of ['user.cardRegistered', 'user.cardReplaced', 'user.cardBlocked']) assert.ok(actions.includes(action), action);

    const tap = body => nurse('/second-check', 'POST', { method: 'card', ...body });
    assert.equal((await tap({ cardNumber: '0499AA00' })).status, 409, 'a replaced card no longer works');
    assert.equal((await tap({ cardNumber: '0411BB22' })).status, 409, 'a blocked card is refused');
    assert.equal((await tap({ cardNumber: 'FFFF0000' })).status, 409, 'an unknown card is refused');
    assert.equal((await tap({ cardNumber: '04D4E5F6' })).status, 400, 'not your own card');
    assert.equal((await tap({ cardNumber: '04A1B2C3', checkerId: 'demo-andres' })).status, 409, 'the card of another person than the chosen checker');
    const response = await tap({ cardNumber: '04 a1 b2 c3' });
    assert.equal(response.status, 200, response.data.error);
    assert.equal(response.data.checkerId, 'demo-eleri', 'the tap chooses the checker');
    const give = await doubleCheckedDose(admin);
    assert.equal((await give(nurse, { secondCheckerId: 'demo-eleri', secondCheckToken: response.data.secondCheckToken })).status, 200);
    assert.equal((await give(nurse, { secondCheckerId: 'demo-eleri', secondCheckToken: response.data.secondCheckToken })).status, 409, 'single-use');
    const events = (await admin('/admin/audit?types=security')).data.entries;
    assert.ok(events.some(entry => entry.action === 'secondCheck.confirmed' && entry.account === 'demo-eleri' && entry.signInMethod === 'card'));
    assert.ok(events.some(entry => entry.action === 'signin.failed' && entry.reason === 'unknown access card' && entry.requestedBy === 'demo-jaana'));

    // The number and its hash never reach a browser; administrators see only whether a card is active or blocked.
    for (const as of [admin, nurse]) {
      const text = JSON.stringify((await as('/workspace')).data);
      assert.ok(!/04:?A1:?B2:?C3|0411BB22/i.test(text) && !text.includes('"hash"'));
    }
    const people = (await admin('/workspace')).data.demoUsers;
    assert.deepEqual(['demo-eleri', 'demo-siim', 'demo-jaana'].map(id => people.find(person => person.id === id).accessCard), ['active', 'blocked', 'active']);
    assert.equal((await nurse('/workspace')).data.demoUsers.find(person => person.id === 'demo-eleri').accessCard, undefined);
  } finally { await app.close(); }
});
