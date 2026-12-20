import test from 'node:test';
import assert from 'node:assert/strict';
import { startEhr } from '../scripts/clinical-review/harness.mjs';

const patientId = 'DEMO-2048';
const baseNote = { patientId, encounterId: 'current' };
const role = {
  label: 'Limited reviewer', basedOn: 'student', permissions: ['editPatient', 'recordContacts', 'recordVitals', 'searchRecords', 'exportRecord'], adGroup: '', idleMinutes: null,
  fieldAccess: { personalCode: 'none', 'contact.address': 'none', 'contact.phone': 'read', 'contact.email': 'write', allergies: 'none' },
  documentAccess: { clinical: 'none', nursing: 'read', consultation: 'write' },
};
const assignment = { roles: ['limited-reviewer'], admin: false, headOf: null, wardId: '4b', grants: [], revokes: [], idleMinutes: null };
const ok = response => { assert.equal(response.status, 200, JSON.stringify(response.data)); return response.data; };
const recordIn = data => data.records.find(record => record.patient.id === patientId);
const noteIn = (data, body) => recordIn(data).notes.find(note => note.body === body);
const forbidden = response => { assert.equal(response.status, 403, JSON.stringify(response.data)); return response; };

test('role API persists granular policies, rejects invalid values, and preserves omitted settings', async () => {
  const app = await startEhr(), admin = app.client();
  try {
    for (const invalid of [{ fieldAccess: null }, { fieldAccess: [] }, { fieldAccess: { unknown: 'read' } }, { fieldAccess: { personalCode: 'invalid' } }, { documentAccess: { unknown: 'read' } }, { documentAccess: { nursing: 'admin' } }]) {
      assert.equal((await admin('/admin/roles/limited-reviewer', 'PUT', { ...role, ...invalid })).status, 400);
    }
    let data = ok(await admin('/admin/roles/limited-reviewer', 'PUT', role));
    let saved = data.roles.find(item => item.id === 'limited-reviewer');
    assert.deepEqual(saved.fieldAccess, role.fieldAccess);
    assert.deepEqual(saved.documentAccess, role.documentAccess);
    const { fieldAccess, documentAccess, ...legacyBody } = role;
    data = ok(await admin('/admin/roles/limited-reviewer', 'PUT', { ...legacyBody, label: 'Renamed reviewer' }));
    saved = data.roles.find(item => item.id === 'limited-reviewer');
    assert.deepEqual(saved.fieldAccess, fieldAccess);
    assert.deepEqual(saved.documentAccess, documentAccess);
    forbidden(await app.client('demo-piret')('/admin/roles/limited-reviewer', 'PUT', { ...role, label: 'Unauthorized change' }));
  } finally { await app.close(); }
});

test('field policies withhold structured values and revisions while partial edits preserve protected siblings', async () => {
  const app = await startEhr(), admin = app.client(), monitor = app.client('demo-piret');
  try {
    ok(await monitor(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } }));
    const contact = { address: 'Granular policy address secret', phone: '+372 5555 9876', email: 'before@example.ee', nextOfKin: { name: 'Policy Kin', relation: 'Spouse', phone: '+372 5555 3333' } };
    ok(await admin(`/patients/${patientId}/details/contact`, 'PUT', { value: contact }));
    const allergy = 'Granular policy allergy secret';
    ok(await admin(`/patients/${patientId}/details/allergies`, 'PUT', { value: [allergy] }));
    const original = recordIn(ok(await admin('/workspace'))).patient;
    const beforeHistory = ok(await admin(`/patients/${patientId}/history`)).history;
    const contactRevision = beforeHistory.find(item => item.entityType === 'contact');
    const allergyRevision = beforeHistory.find(item => item.entityType === 'allergies');
    ok(await admin('/admin/roles/limited-reviewer', 'PUT', role));
    ok(await admin('/admin/users/demo-piret', 'PUT', assignment));
    let data = ok(await monitor('/workspace'));
    assert.equal(data.currentUser.fieldAccess.personalCode, 'none');
    assert.equal(data.currentUser.fieldAccess['contact.phone'], 'read');
    assert.equal(data.currentUser.documentAccess.clinical, 'none');
    assert.equal(data.roles.find(item => item.id === 'limited-reviewer').fieldAccess.personalCode, 'none');
    const visible = recordIn(data).patient;
    assert.equal(visible.contact.phone, contact.phone);
    assert.equal(visible.contact.email, contact.email);
    for (const route of ['/workspace', `/patients/${patientId}/history`, `/patients/${patientId}/extract`, '/fhir/Patient?patient=' + patientId, `/patients/${patientId}/hl7`]) {
      const text = JSON.stringify(ok(await monitor(route)));
      assert.ok(!text.includes(contact.address), route + ' must hide the address');
      assert.ok(!text.includes(allergy), route + ' must hide allergy values');
      assert.ok(!text.includes(original.personalCode), route + ' must hide the personal code');
    }
    forbidden(await monitor(`/patients/${patientId}/details/contact`, 'PUT', { value: { phone: '+372 5555 0000' } }));
    forbidden(await monitor(`/patients/${patientId}/details/contact`, 'PUT', { value: { address: 'Replacement' } }));
    forbidden(await monitor(`/patients/${patientId}/details/allergies`, 'PUT', { value: ['Replacement allergy'] }));
    forbidden(await monitor(`/revisions/${contactRevision.id}/revert`, 'POST', {}));
    forbidden(await monitor(`/revisions/${allergyRevision.id}/revert`, 'POST', {}));
    ok(await monitor(`/patients/${patientId}/details/contact`, 'PUT', { value: { email: 'after@example.ee' } }));
    const saved = recordIn(ok(await admin('/workspace'))).patient.contact;
    assert.deepEqual(saved, { ...contact, email: 'after@example.ee' });
    data = ok(await admin('/admin/roles/limited-reviewer', 'PUT', { ...role, fieldAccess: { ...role.fieldAccess, 'contact.phone': 'none' } }));
    assert.equal(data.roles.find(item => item.id === 'limited-reviewer').fieldAccess['contact.phone'], 'none');
    const activeSession = recordIn(ok(await monitor('/workspace'))).patient;
    assert.ok(!JSON.stringify(activeSession).includes(contact.phone), 'A role edit takes effect in the existing session');
  } finally { await app.close(); }
});

test('weight policy also covers vital observations and their event details without blocking unrelated observations', async () => {
  const app = await startEhr(), admin = app.client(), monitor = app.client('demo-piret');
  try {
    ok(await monitor(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } }));
    ok(await admin(`/patients/${patientId}/details/weightKg`, 'PUT', { value: 73.6 }));
    const measured = { patientId, round: null, time: '2026-12-04T10:15:00+02:00', values: { weight: 73.6, heartRate: 77 } };
    const recorded = recordIn(ok(await admin('/vitals', 'POST', measured))).vitals.find(item => item.values.weight === 73.6);
    assert.ok(recorded);
    const weightPolicy = { ...role, basedOn: 'nurse', fieldAccess: { weightKg: 'none' }, documentAccess: {} };
    ok(await admin('/admin/roles/limited-reviewer', 'PUT', weightPolicy));
    ok(await admin('/admin/users/demo-piret', 'PUT', assignment));
    const hidden = recordIn(ok(await monitor('/workspace')));
    assert.equal(hidden.patient.weightKg, null);
    const hiddenVital = hidden.vitals.find(item => item.id === recorded.id);
    assert.ok(hiddenVital.values.weight == null, 'The same weight must be hidden in structured observations');
    assert.equal(hiddenVital.values.heartRate, 77);
    const hiddenEvent = hidden.events.find(item => item.id === 'vitals-' + recorded.id);
    assert.ok(hiddenEvent);
    assert.ok(hiddenEvent.values.weight == null);
    assert.ok(!(hiddenEvent.detail || '').includes('73.6'), 'Event summaries must not repeat a hidden structured weight');
    for (const route of [`/patients/${patientId}/history`, `/patients/${patientId}/extract`]) {
      assert.ok(!JSON.stringify(ok(await monitor(route))).includes('73.6'), route + ' must hide weight aliases and generated details');
    }
    ok(await admin('/admin/roles/limited-reviewer', 'PUT', { ...weightPolicy, fieldAccess: { weightKg: 'read' } }));
    const visible = recordIn(ok(await monitor('/workspace')));
    assert.equal(visible.patient.weightKg, 73.6);
    assert.equal(visible.vitals.find(item => item.id === recorded.id).values.weight, 73.6);
    const before = visible.vitals.length;
    forbidden(await monitor('/vitals', 'POST', { patientId, round: null, time: '2026-12-04T10:20:00+02:00', values: { weight: 74.1, heartRate: 79 } }));
    assert.equal(recordIn(ok(await admin('/workspace'))).vitals.length, before, 'A refused weight update must not save part of the observations');
    const saved = recordIn(ok(await monitor('/vitals', 'POST', { patientId, round: null, time: '2026-12-04T10:21:00+02:00', values: { heartRate: 81 } })));
    assert.equal(saved.vitals.length, before + 1);
    assert.ok(saved.vitals.some(item => item.values.heartRate === 81));
  } finally { await app.close(); }
});

test('document policies protect bodies, searches, statistics, exports and every note mutation', async () => {
  const app = await startEhr(), admin = app.client(), monitor = app.client('demo-piret');
  try {
    ok(await monitor(`/patients/${patientId}/access`, 'POST', { reason: { kind: 'treatment' } }));
    const clinicalBody = 'granularclinicalsecrettoken';
    const nursingBody = 'granularnursingreadtoken';
    // A nurse does not write doctors' notes (server-side per-role types), so the doctor writes the clinical one.
    const clinical = noteIn(ok(await admin('/notes', 'POST', { ...baseNote, kind: 'clinical', body: clinicalBody })), clinicalBody);
    const nursing = noteIn(ok(await monitor('/notes', 'POST', { ...baseNote, kind: 'nursing', body: nursingBody })), nursingBody);
    const revisions = ok(await monitor(`/patients/${patientId}/history`)).history;
    const nursingRevision = revisions.find(item => item.entityId === nursing.id && item.entityType === 'note');
    ok(await admin('/admin/roles/limited-reviewer', 'PUT', role));
    ok(await admin('/admin/users/demo-piret', 'PUT', assignment));
    const data = ok(await monitor('/workspace'));
    assert.equal(noteIn(data, clinicalBody), undefined);
    assert.ok(noteIn(data, nursingBody));
    assert.equal(noteIn(data, nursingBody).canEdit, false);
    for (const route of [`/patients/${patientId}/history`, `/patients/${patientId}/extract`, `/fhir/DocumentReference?patient=${patientId}`, `/patients/${patientId}/hl7`]) {
      const result = await monitor(route);
      assert.equal(result.status, 200, JSON.stringify(result.data));
      assert.ok(!JSON.stringify(result.data).includes(clinicalBody), route + ' must hide the clinical note');
    }
    for (const kind of ['clinical', 'nursing']) forbidden(await monitor('/notes', 'POST', { ...baseNote, kind, body: 'Forbidden new note' }));
    for (const note of [clinical, nursing]) {
      const denied = [
        await monitor(`/notes/${note.id}`, 'PUT', { body: 'Forbidden revision', expectedVersion: note.version + 99 }),
        await monitor(`/notes/${note.id}/addendum`, 'POST', { body: 'Forbidden addendum' }),
        await monitor(`/notes/${note.id}/sign`, 'POST', { expectedVersion: note.version }),
        await monitor(`/notes/${note.id}/move`, 'POST', { patientId: 'DEMO-2051', encounterId: 'current', reason: 'Wrong patient' }),
      ];
      for (const response of denied) {
        forbidden(response);
        assert.equal(response.data.error, 'Your role cannot change this document type.');
        assert.ok(!JSON.stringify(response.data).includes(clinicalBody));
      }
    }
    forbidden(await monitor(`/revisions/${nursingRevision.id}/revert`, 'POST', {}));
    forbidden(await monitor('/notes', 'POST', { ...baseNote, kind: 'consultation', body: 'Forbidden copy', copiedFrom: clinical.id, copyReviewed: true }));
    const writableBody = 'granularconsultationwritetoken';
    const writable = noteIn(ok(await monitor('/notes', 'POST', { ...baseNote, kind: 'consultation', body: writableBody })), writableBody);
    assert.ok(writable);
    assert.equal(writable.status, 'Awaiting signature');
    ok(await monitor(`/notes/${writable.id}`, 'PUT', { body: writableBody + ' revised', expectedVersion: writable.version }));
    // A doctor-based policy also reaches SQL report counts, without changing its document restrictions.
    const doctorPolicy = { ...role, basedOn: 'doctor' };
    ok(await admin('/admin/roles/limited-reviewer', 'PUT', doctorPolicy));
    ok(await admin('/admin/users/demo-piret', 'PUT', { ...assignment, headOf: 'medicine' })); // Reports are for department heads.
    assert.equal(ok(await monitor('/search?q=' + clinicalBody)).total, 0);
    assert.equal(ok(await monitor('/search?q=' + nursingBody)).total, 1);
    const spec = { dataset: 'notes', from: '2026-12-04', to: '2026-12-04', measure: 'count', groupBy: 'none', filterField: null, filterValue: '' };
    const count = () => monitor('/reports/run', 'POST', { spec }).then(ok).then(data => data.total);
    const before = await count();
    ok(await admin('/notes', 'POST', { ...baseNote, kind: 'clinical', body: 'Another hidden clinical note' }));
    assert.equal(await count(), before, 'SQL statistics exclude hidden document types');
    ok(await admin('/notes', 'POST', { ...baseNote, kind: 'nursing', body: 'Another visible nursing note' }));
    assert.equal(await count(), before + 1);
    ok(await admin('/admin/roles/limited-reviewer', 'PUT', { ...doctorPolicy, documentAccess: { ...role.documentAccess, clinical: 'read', nursing: 'none' } }));
    const updated = ok(await monitor('/workspace'));
    assert.ok(noteIn(updated, clinicalBody), 'Read access changes in the active session');
    assert.equal(noteIn(updated, nursingBody), undefined);
  } finally { await app.close(); }
});
