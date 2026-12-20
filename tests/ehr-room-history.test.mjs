import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';

test('room history limits review to valid register entries, periods and readable charts', async () => {
  const app = await fixture();
  try {
    const reviewer = await app.as('demo-infection-nurse'), doctor = await app.as('demo-andres');
    const index = 'DEMO-2106', departed = 'DEMO-2107';
    const from = '2026-12-03T05:00:00Z', to = '2026-12-04T05:00:00Z', end = '2026-12-03T12:00:00.000Z';
    const ok = async (client, ...args) => {
      const response = await client(...args);
      assert.equal(response.status, 200, response.data.error);
      return response.data;
    };
    const register = async (patientId, kind) => {
      const data = await ok(reviewer, '/infection/register', 'POST', { patientId, agentId: 'influenza', kind, isolation: 'Droplet', from });
      return data.infectionOncology.rows.find(row => row.patientId === patientId && row.agentId === 'influenza').id;
    };
    const id = await register(index, 'Infection');
    const path = entry => '/infection/register/' + entry + '/room-history';
    const query = '?from=' + from + '&to=' + to;
    const url = path(id) + query;
    assert.equal((await doctor(url)).status, 403);
    assert.equal((await (await app.as('demo-kai'))(url)).status, 403);
    assert.equal((await reviewer(path('missing') + query)).status, 404);
    for (const period of ['', '?from=bad&to=' + to, '?from=' + to + '&to=' + from, '?from=' + from + '&to=2099-01-01T00:00:00Z', query + '&to=' + to]) {
      assert.equal((await reviewer(path(id) + period)).status, 400);
    }
    const contact = await register('DEMO-2108', 'Exposed contact');
    assert.equal((await reviewer(path(contact) + query)).status, 404);

    await ok(doctor, '/patients/' + departed + '/access', 'POST', { reason: { kind: 'treatment' } });
    await ok(doctor, '/patients/' + departed + '/encounters/current/discharge', 'POST', { time: end, destination: 'Home', confirmWarnings: true });
    const hidden = await ok(reviewer, url);
    assert.equal(hidden.withheld, true);
    assert.deepEqual(hidden.matches, []);
    assert.ok(!JSON.stringify(hidden).includes(departed) && !JSON.stringify(hidden).includes(end));

    await ok(reviewer, '/patients/' + departed + '/access', 'POST', { reason: { kind: 'infection' } });
    const visible = await ok(reviewer, url);
    assert.equal(visible.withheld, false);
    assert.deepEqual(visible.matches, [{ patientId: departed, ward: 'Ward 4B', bed: '18-2', from: '2026-12-03T06:00:00.000Z', to: end }]);
    await ok(reviewer, '/infection/register/' + id, 'POST', { error: true, expectedVersion: 1 });
    assert.equal((await reviewer(url)).status, 404);
  } finally { await app.close(); }
});
