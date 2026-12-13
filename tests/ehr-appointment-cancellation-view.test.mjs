import test from 'node:test';
import assert from 'node:assert/strict';
import { appointmentCancelButton, installOutpatient, renderSchedule, seedTemplates, templateSlots, roomKey } from '../ehr/outpatient.js';
import { installSpecialties, renderSpecialtyCare } from '../ehr/specialties-view.js';
import { patientRecords } from '../ehr/model.js';

test('cancellation is available from dialysis records and room calendars through the existing reason and version flow', async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  try {
    const rootHandlers = {}, dialogHandlers = {};
    const surface = handlers => ({ addEventListener(type, handler) { (handlers[type] ||= []).push(handler); }, querySelector: () => null });
    const root = surface(rootHandlers), dialog = surface(dialogHandlers);
    const record = structuredClone(patientRecords[0]);
    const template = seedTemplates.find(item => item.id === 'TPL-RILEY-HD1');
    const appointment = { ...templateSlots(template, '2026-12-07')[0], id: 'DIALYSIS-BOOKED', patientId: record.patient.id, visitType: 'Procedure', status: 'Booked', version: 3 };
    const appointments = [appointment, { ...appointment, id: 'DIALYSIS-FINISHED', status: 'Finished', start: '2026-12-09T05:30:00Z', end: '2026-12-09T09:30:00Z' }];
    const state = { role: 'clinician', currentUser: { role: 'doctor' }, specialtyGroup: 'dialysis', outpatient: { appointments, templates: [template], blocks: [] }, referrals: [], schedule: { by: 'room', id: roomKey(template), range: 'week', date: '2026-12-07' } };
    let opened, saved;
    const context = {
      state, root, dialog, records: () => [record], record: () => record,
      patientIdentity: patient => patient.name, date: value => value, time: value => value.slice(11, 16), stamp: value => value, icon: () => '',
      heading: title => `<h1>${title}</h1>`, openDialog: (...args) => { opened = args; }, saveChange: (...args) => { saved = args; },
    };
    installOutpatient(context);
    installSpecialties(context);
    const specialtyPage = renderSpecialtyCare();
    assert.match(specialtyPage, /data-op-cancel="DIALYSIS-BOOKED"/);
    assert.doesNotMatch(specialtyPage, /data-op-cancel="DIALYSIS-FINISHED"/);
    for (const range of ['day', 'week', 'month']) {
      state.schedule.range = range;
      const roomCalendar = renderSchedule();
      assert.match(roomCalendar, /data-op-cancel="DIALYSIS-BOOKED"/, `${range} room calendar exposes cancellation`);
      assert.doesNotMatch(roomCalendar, /data-op-cancel="DIALYSIS-FINISHED"/);
    }
    const target = { closest: selector => selector.includes('[data-op-cancel]') ? { dataset: { opCancel: appointment.id } } : null };
    for (const click of rootHandlers.click) click({ type: 'click', target });
    assert.equal(opened[0], 'Cancel appointment');
    assert.match(opened[1], /id="op-cancel-reason"[^>]*required/);
    dialog.querySelector = selector => selector === '#op-cancel-reason' ? { value: '  Patient requested another date  ' } : null;
    for (const submit of dialogHandlers.submit) submit({ target: { id: 'op-cancel-form', dataset: { id: appointment.id } }, preventDefault() {} });
    assert.equal(saved[0], 'appointments/DIALYSIS-BOOKED/cancel');
    assert.deepEqual(saved[1], { expectedVersion: 3, reason: 'Patient requested another date' });
    assert.equal(saved[3].errorId, 'dialog-error');
    // The scheduler only has the abbreviated row. The server checks patient-specific warnings.
    const { patientId, visitType, clinic, deviceId, ...short } = appointment;
    state.outpatient.appointments = [{ ...short, anonymous: true }];
    const move = { closest: selector => selector.includes('[data-op-move]') ? { dataset: { opMove: appointment.id } } : null };
    for (const click of rootHandlers.click) click({ type: 'click', target: move });
    assert.equal(opened[0], 'Move appointment');
    const start = templateSlots(template, '2026-12-09')[0].start;
    dialog.querySelector = selector => selector === '#op-slot' ? { value: template.id + '|' + start } : null;
    const submitMove = () => dialogHandlers.submit.forEach(submit => submit({ target: { id: 'op-move-form', dataset: { id: appointment.id } }, preventDefault() {} }));
    submitMove();
    assert.equal(saved[0], 'appointments/DIALYSIS-BOOKED/move');
    assert.deepEqual(saved[1], { expectedVersion: 3, templateId: template.id, start, confirmWarnings: false });
    const box = {};
    dialog.querySelector = selector => selector === '#op-warnings' ? box : selector === '#op-confirm' ? { checked: true } : { value: template.id + '|' + start };
    saved[3].onWarnings(['The patient has another appointment on this day.']);
    assert.match(box.innerHTML, /op-confirm/);
    submitMove();
    assert.equal(saved[1].confirmWarnings, true);
    state.outpatient.appointments = [{ ...appointment, status: 'Arrived' }];
    const finish = { closest: selector => selector.includes('[data-op-action]') ? { dataset: { opId: appointment.id, opAction: 'finish' } } : null };
    for (const click of rootHandlers.click) click({ type: 'click', target: finish });
    saved[3].onWarnings([{ kind: 'prescription', name: 'Active medicine' }]);
    assert.match(opened[1], /Active medicine/);
    for (const submit of dialogHandlers.submit) submit({ target: { id: 'op-finish-form', dataset: { id: appointment.id, version: '3' } }, preventDefault() {} });
    assert.equal(saved[0], 'appointments/DIALYSIS-BOOKED/finish');
    assert.deepEqual(saved[1], { expectedVersion: 3, confirmWarnings: true });
    assert.equal(appointmentCancelButton(appointment, { role: 'student' }, 'clinician'), '');
    assert.equal(appointmentCancelButton(appointment, { role: 'doctor', permissions: [] }, 'clinician'), '');
    assert.equal(appointmentCancelButton(appointment, { role: 'doctor' }, 'patient'), '');
    await Promise.resolve();
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
