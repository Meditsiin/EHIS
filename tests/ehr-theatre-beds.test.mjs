import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresDatabase } from '../server/ehr-postgres.mjs';
import { seedOperations } from '../ehr/or-icu.js';

for (const ward of ['Recovery', 'Ward 4B', 'ICU']) {
  test('theatre transfers respect an active booking in ' + ward, async () => {
    const app = await fixture();
    try {
      const doctor = await app.as('demo-andres'), nurse = await app.as('demo-jaana');
      const bed = ward === 'Ward 4B' ? '11' : '1';
      const booking = await doctor('/bed-bookings', 'POST', { patientId: 'DEMO-2062', ward, bed, from: '2026-12-04', nights: 2, reason: 'Planned admission' });
      assert.equal(booking.status, 200, booking.data.error);
      const op = { ...structuredClone(seedOperations[0]), id: 'OP-BED-BOOKING', encounterId: 'current', events: [], version: 1 };
      const db = new PostgresDatabase(app.databasePath);
      try { db.prepare('INSERT INTO operations (id,data) VALUES (?,?)').run(op.id, JSON.stringify(op)); } finally { db.close(); }
      const event = body => nurse('/operations/' + op.id + '/event', 'POST', body);
      const arrival = await event({ key: 'recovery-arrival', time: '2026-12-04T08:20:00.000Z', expectedVersion: 1 });
      assert.equal(arrival.status, 200, arrival.data.error);
      const position = result => result.data.records.find(r => r.patient.id === op.patientId).patient.location;
      if (ward === 'Recovery') {
        assert.equal(position(arrival).ward, ward);
        assert.equal(position(arrival).bed, '2');
        return;
      }
      const departure = await event({ key: 'recovery-discharge', time: '2026-12-04T08:25:00.000Z', expectedVersion: 2,
        ...(ward === 'ICU' ? { destination: 'icu' } : { destination: 'ward', wardBed: bed }) });
      if (ward === 'ICU') {
        assert.equal(departure.status, 200, departure.data.error);
        assert.equal(position(departure).ward, ward);
        assert.notEqual(position(departure).bed, bed);
      } else {
        assert.equal(departure.status, 409);
        const unchanged = await nurse('/workspace');
        assert.equal(position(unchanged).ward, 'Recovery');
        assert.equal(unchanged.data.orIcu.operations.find(item => item.id === op.id).version, 2);
      }
    } finally { await app.close(); }
  });
}
