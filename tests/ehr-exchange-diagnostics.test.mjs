import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnosticsReport, checkFhir, checkHl7 } from '../ehr/exchange-diagnostics.js';
import { canReadExchangeDiagnostics } from '../ehr/interop.js';

test('diagnostics require technical privileges and unrestricted fields', () => {
  assert.ok(canReadExchangeDiagnostics({ admin: true }));
  assert.ok(canReadExchangeDiagnostics({ roles: ['doctor', 'itadmin'] }));
  assert.ok(!canReadExchangeDiagnostics({ roles: ['auditor'], permissions: ['readLogs'] }));
  assert.ok(!canReadExchangeDiagnostics({ roles: ['doctor'], permissions: ['exchangeData'] }));
  assert.ok(!canReadExchangeDiagnostics({ admin: true, documentAccess: { nursing: 'none' } }));
});

test('the report includes aggregate counts only, even when errors contain patient information', () => {
  const patient = 'patient-identifying detail';
  const messages = ['Accepted', 'Processed', 'Failed', 'Rejected', 'Pending'].map(status => ({
    status, system: 'tis', patientId: patient, id: patient, request: patient, by: patient,
    reason: patient, records: [{ id: patient }], retryOf: status === 'Accepted' ? patient : null,
    processingMs: status === 'Accepted' ? 12 : null,
  }));
  const report = diagnosticsReport({ messages, systems: [{ id: 'tis', mode: 'Online', launchUrl: patient }] },
    [{ standard: 'FHIR R4', errors: [patient], count: 2, unavailable: 0 }]);
  assert.deepEqual(report.totals, { successful: 2, failed: 2, pending: 1, retries: 1 });
  assert.equal(report.systems[0].averageProcessingMs, 12);
  assert.equal(report.structuralChecks[0].issues, 1);
  assert.ok(!JSON.stringify(report).includes(patient));
});

test('structural checks identify missing fields, broken references and invalid messages', () => {
  assert.ok(checkFhir('Patient', { resourceType: 'Patient', id: 'a', identifier: [] }, 'a').errors[0].includes('identifier'));
  const resource = { id: 'test', resourceType: 'Observation', status: 'final', code: { text: 'test' }, subject: { reference: 'Patient/a' } };
  const bundle = { resourceType: 'Bundle', entry: [{ resource }] };
  assert.deepEqual(checkFhir('Observation', bundle, 'a'), { count: 1, errors: [] });
  assert.match(checkFhir('Observation', bundle, 'b').errors[0], /subject.reference/);
  assert.ok(checkHl7('invalid').length);
  assert.ok(checkHl7('MSH|^~|source|demo|target|demo|20261212||ADT^A01|id|P|2.5').includes('PID-3'));
});
