import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ehr-fixture.mjs';
import { builtInRoles, patientFieldDefinitions, resolveAccess, savedBuiltInRole, rightsVersion } from '../ehr/permissions.js';
import { canInitiateInvoice, canRetryInvoice, canCreditInvoice, canCode } from '../ehr/billing.js';
import { workspacesFor } from '../ehr/navigation.js';
import { directoryAccess } from '../server/ehr-support.mjs';

const maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';
const ok = response => { assert.equal(response.status, 200, response.data?.error); return response.data; };
const select = async (call, id) => ok(await call('/workspace?patient=' + id));
const issue = { patientId: leo, encounterId: 'current', kind: 'Invoice', payerId: 'payer-hif' };

test('support roles have independent workspaces and billing rights', () => {
  for (const id of ['registrar', 'ward-assistant', 'billing']) {
    const user = resolveAccess([id], builtInRoles);
    assert.deepEqual(user.baseRoles, []);
    assert.deepEqual(workspacesFor(user).map(area => area.id), ['support']);
    assert.ok(Object.values(user.documentAccess).every(level => level === 'none'));
    for (const field of Object.keys(patientFieldDefinitions)) {
      const contact = ['contact.phone', 'contact.email', 'contact.address', 'contact.nextOfKin'].includes(field);
      const expected = field === 'personalCode' ? 'read' : contact && ['registrar', 'ward-assistant'].includes(id) ? 'write' : 'none';
      assert.equal(user.fieldAccess[field], expected, `${id}/${field}`);
    }
  }
  const bare = resolveAccess(['desk'], [{ id: 'desk', basedOn: null, permissions: ['register', 'book'] }]);
  assert.equal(bare.supportRole, 'registrar');
  assert.ok(directoryAccess(bare));
  const restricted = resolveAccess(['desk'], [{ id: 'desk', basedOn: 'registrar', permissions: ['register'], studyIds: ['fictional'] }]);
  assert.ok(!directoryAccess(restricted));
  const nurse = resolveAccess(['nurse'], builtInRoles);
  assert.ok(canInitiateInvoice(nurse));
  assert.ok(!canCode(nurse) && !canRetryInvoice(nurse) && !canCreditInvoice(nurse));
  assert.ok(!canInitiateInvoice(resolveAccess(['nurse'], builtInRoles, [], ['issueInvoice'])));
  assert.ok(!canInitiateInvoice(resolveAccess(['desk'], [{ id: 'desk', basedOn: 'nurse', permissions: [] }])));
});

test('registration finds an existing off-ward patient and books without chart access', async () => {
  const app = await fixture();
  try {
    const desk = await app.as('demo-registrar');
    const admin = await app.as();
    for (const roles of [['nurse', 'registrar'], ['registrar', 'billing']]) {
      assert.equal((await admin('/admin/users/demo-registrar', 'PUT', { roles, admin: false, headOf: null })).status, 400);
    }
    assert.deepEqual(ok(await desk('/workspace')).records, []);
    assert.equal(ok(await desk('/patients?q=99000002062')).patients[0].id, nora);
    const view = await select(desk, nora);
    assert.equal(view.records[0].patient.name, 'Nora Williams');
    assert.ok(view.records[0].patient.contact.phone);
    assert.equal(view.records[0].patient.contact.nextOfKin, null, 'the registrar records the next of kin');
    assert.equal(view.records[0].notes, undefined);
    assert.equal(view.billing, undefined);
    assert.equal((await desk('/patients/' + nora + '/chart')).status, 403);
    assert.equal((await desk('/patients/' + nora + '/details/conditions', 'PUT', { value: [] })).status, 403);
    const phone = '+000 5550 0399';
    const changed = ok(await desk('/patients/' + nora + '/details/contact', 'PUT', { value: { phone } }, 'support'));
    assert.equal(changed.records[0].patient.contact.phone, phone);
    const appt = { patientId: nora, templateId: 'TPL-ELENA-IM', start: '2026-12-07T08:00:00+02:00', priority: 'Routine', visitType: 'Follow-up visit', reason: 'Follow-up', confirmWarnings: true };
    const saved = ok(await desk('/appointments', 'POST', appt));
    assert.ok(saved.outpatient.appointments.some(item => item.patientId === nora && item.status === 'Booked'));
    assert.equal((await desk('/appointments', 'POST', appt)).status, 409);
    assert.equal((await desk('/billing/invoices', 'POST', issue)).status, 403);
    const registered = ok(await desk('/patients', 'POST', { unknown: true, sex: 'Female', age: 48, name: 'Unknown visitor' }, 'support'));
    assert.equal(registered.records[0].patient.id, registered.registeredPatientId);
    assert.equal(registered.records[0].vitals, undefined);
  } finally { await app.close(); }
});

test('only saved ward assistant roles gain the new default and explicit restrictions still apply', () => {
  const saved = { permissions: [], rightsVersion: 1 };
  const assistant = builtInRoles.find(role => role.id === 'ward-assistant');
  assert.deepEqual(savedBuiltInRole(assistant, saved).permissions, ['recordContacts']);
  assert.deepEqual(savedBuiltInRole(assistant, { ...saved, rightsVersion }).permissions, []);
  assert.deepEqual(savedBuiltInRole(builtInRoles.find(role => role.id === 'nurse'), saved).permissions, []);
  const limited = resolveAccess([assistant.id], [{ ...assistant, fieldAccess: { 'contact.nextOfKin': 'read' } }]);
  assert.equal(limited.fieldAccess.contacts, 'read');
  assert.equal(resolveAccess([assistant.id], builtInRoles, [], ['recordContacts']).fieldAccess['contact.phone'], 'none');
});

test('ward assistants update contacts on their ward without chart access or other patient edits', async () => {
  const app = await fixture();
  try {
    const clerk = await app.as('demo-assistant');
    const details = '/patients/' + maya + '/details/';
    const patient = (await select(clerk, maya)).records[0].patient;
    assert.ok(patient.contact.phone);
    assert.equal(patient.insurance, undefined);
    assert.equal((await clerk('/patients/' + maya + '/chart')).status, 403);
    assert.equal((await clerk(details + 'language', 'PUT', { value: [] })).status, 403);
    assert.equal((await clerk(details + 'contact', 'PUT', { value: { email: 'invalid' } })).status, 400);
    const nextOfKin = { name: 'Demo Parent', relation: 'Parent', phone: '+000 5550 0321' };
    const phone = '+000 5550 0322';
    ok(await clerk(details + 'contact', 'PUT', { value: { phone, nextOfKin } }, 'support'));
    const contacts = [{ ...nextOfKin, name: 'Demo Guardian', role: 'Guardian' }];
    ok(await clerk(details + 'contacts', 'PUT', { value: contacts }, 'support'));
    const updated = (await select(clerk, maya)).records[0].patient;
    assert.equal(updated.contact.phone, phone);
    assert.equal(updated.contact.nextOfKin.name, nextOfKin.name);
    assert.deepEqual(updated.contacts, contacts.map(contact => ({ ...contact, information: null })), 'consent to disclosure is optional');
    const admin = await app.as();
    ok(await admin('/admin/users/demo-assistant', 'PUT', { roles: ['ward-assistant'], admin: false, headOf: null, revokes: ['recordContacts'] }));
    const restricted = await app.as('demo-assistant');
    const view = (await select(restricted, maya)).records[0].patient;
    assert.equal(view.contact, undefined);
    assert.equal(view.contacts, undefined);
    assert.equal((await restricted(details + 'contacts', 'PUT', { value: [] })).status, 403);
  } finally { await app.close(); }
});

test('ward assistant sees the pending exam only and reschedules a single transport', async () => {
  const app = await fixture();
  try {
    const clerk = await app.as('demo-assistant');
    const page = await select(clerk, maya);
    assert.ok(page.records[0].events.some(item => item.label === 'Chest radiograph'));
    assert.equal(page.records[0].imaging, undefined);
    assert.equal(page.billing, undefined);
    assert.deepEqual((await select(clerk, nora)).records, []);
    const trip = { patientId: maya, mode: 'Wheelchair', time: '2026-12-04T12:40:00+02:00', from: '4B', to: 'Radiology', attendant: true };
    assert.equal((await clerk('/transports', 'POST', { ...trip, patientId: nora })).status, 403);
    const saved = ok(await clerk('/transports', 'POST', trip)).records[0].transports.at(-1);
    assert.equal((await clerk('/transports', 'POST', trip)).status, 409);
    const path = '/transports/' + saved.id + '/move';
    const body = { time: '2026-12-04T12:45:00+02:00', expectedVersion: saved.version };
    ok(await clerk(path, 'POST', body));
    assert.equal((await clerk(path, 'POST', body)).status, 409);
    const trips = (await select(clerk, maya)).records[0].transports;
    assert.equal(trips.length, 1);
    assert.equal(trips[0].id, saved.id);
    assert.equal(Date.parse(trips[0].time), Date.parse(body.time));
    assert.equal((await clerk('/billing/debt/' + maya, 'POST', {})).status, 403);
  } finally { await app.close(); }
});

test('billing clerk can correct and retry without clinical or admin privileges, nurse can issue after hours', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as(), clerk = await app.as('demo-billing'), nurse = await app.as('demo-jaana');
    const rejected = ok(await doctor('/billing/invoices', 'POST', { ...issue, testChannel: true })).billing.invoices.at(-1);
    const view = await select(clerk, leo);
    assert.ok(view.records[0].chargeRows.current.length);
    assert.equal(view.billing.messages[0].answer.status, 'Rejected');
    assert.equal(view.billing.messages[0].message, undefined);
    assert.equal(view.records[0].vitals, undefined);
    assert.equal(view.records[0].patient.contact, undefined);
    assert.ok(view.support.directory.every(patient => !patient.bed));
    assert.equal(view.currentUser.admin, false);
    ok(await clerk('/ops/notice'));
    assert.equal((await clerk('/ops/status')).status, 403);
    assert.equal((await clerk('/admin/audit')).status, 403);
    assert.equal((await clerk('/patients/' + leo + '/history')).status, 403);
    assert.equal((await clerk('/vitals', 'POST', { patientId: leo })).status, 403);
    // Billing reaches a visit of the last 30 days on any ward (Nora's outpatient visit), not an older stay.
    ok(await clerk('/billing/debt/' + nora, 'POST', {}));
    assert.equal((await clerk('/billing/debt/DEMO-2070', 'POST', {})).status, 403);
    ok(await clerk('/billing/debt/' + leo, 'POST', {}));
    const retry = '/billing/invoices/' + rejected.id + '/retry';
    const reason = { expectedVersion: 1, reason: 'Verified source code' };
    assert.equal((await nurse(retry, 'POST', reason)).status, 403);
    ok(await clerk(retry, 'POST', reason));
    const records = (await select(clerk, leo)).billing.invoices;
    assert.deepEqual(records.map(item => [item.id, item.status]), [[rejected.id, 'Issued']]);
    assert.equal((await clerk('/billing/invoices/' + rejected.id + '/cancel', 'POST', { ...reason, expectedVersion: 2 })).status, 403);
    const wound = { patientId: maya, encounterId: 'current', serviceId: 'proc-wound', date: '2026-12-04', quantity: 1, minutes: 25, site: 'central', study: false, data: { 'Wound location': 'Left shin', 'Dressing used': 'Foam' }, comment: 'Demo' };
    ok(await nurse('/billing/services', 'POST', wound));
    const rows = ok(await nurse('/billing/services', 'POST', { ...wound, confirm: true })).billing.stored;
    const path = '/billing/services/' + rows.at(-1).id + '/void';
    assert.equal((await clerk(path, 'POST', {})).status, 400);
    ok(await clerk(path, 'POST', { reason: 'Duplicate' }));
    assert.deepEqual((await select(clerk, maya)).records[0].chargeRows.current.filter(item => item.origin === 'manual').map(item => item.status), ['Active','Voided']);
    const sent = ok(await nurse('/billing/invoices', 'POST', { ...issue, patientId: maya }));
    assert.equal(sent.billing.invoices.at(-1).status, 'Issued');
    const account = await select(clerk, maya);
    assert.doesNotMatch(JSON.stringify([account.records, account.billing]), /amlodipine|med-amlodipine|Wound location/i);
    assert.ok(account.records[0].chargeRows.current.some(item => item.id.includes('|charge|')));
    assert.equal((await nurse('/billing/invoices', 'POST', { ...issue, patientId: maya })).status, 409);
    const copay = ok(await nurse('/billing/invoices', 'POST', { patientId: maya, encounterId: 'current', kind: 'Co-payment' }));
    assert.equal(copay.billing.invoices.at(-1).total, 50);
  } finally { await app.close(); }
});

test('billing searches the tariff catalogue; a ward assistant reaches another unit\'s patient only while a transport is open', async () => {
  const app = await fixture();
  try {
    const doctor = await app.as(), clerk = await app.as('demo-billing'), assistant = await app.as('demo-assistant');
    assert.ok(Array.isArray(ok(await clerk('/catalogues/search', 'POST', { kind: 'tariff', query: '7903' })).rows));
    assert.equal((await clerk('/catalogues/search', 'POST', { kind: 'tariff', query: '7903', page: -1 })).status, 400);
    assert.equal((await assistant('/catalogues/search', 'POST', { kind: 'tariff', query: '7903' })).status, 403);

    assert.deepEqual((await select(assistant, nora)).records, [], 'No transport yet');
    const trip = { patientId: nora, mode: 'Stretcher', from: 'Emergency department', to: 'Radiology', time: new Date(Date.parse(ok(await doctor('/workspace')).now) + 3600000).toISOString() };
    assert.equal((await assistant('/transports', 'POST', trip)).status, 403, 'She cannot open a transport herself');
    ok(await doctor(`/patients/${nora}/access`, 'POST', { reason: { kind: 'treatment' } }));
    const saved = ok(await doctor('/transports', 'POST', trip)).records.find(item => item.patient.id === nora).transports.at(-1);
    const page = await select(assistant, nora);
    assert.deepEqual(page.records[0].transports.map(item => item.id), [saved.id]);
    assert.deepEqual([page.records[0].events, page.records[0].patient.contact, page.records[0].notes], [[], undefined, undefined], 'Transport details only');
    assert.equal((await assistant(`/patients/${nora}/details/contact`, 'PUT', { value: { phone: '+000 5550 0312' } })).status, 403);
    for (const status of ['Accepted', 'Departed', 'Done']) ok(await assistant(`/transports/${saved.id}/status`, 'POST', { status, expectedVersion: (await select(assistant, nora)).records[0].transports[0].version }));
    assert.deepEqual((await select(assistant, nora)).records, [], 'Access ends with the transport');
  } finally { await app.close(); }
});
