import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultOrderConfig, orderCatalogues, machinesOf, machineOf, checkStudyMachine, studiesOf,
  prerequisites, checkFieldValues, openingHours, slotTimes, freeTimes, checkStudyTime,
  studyOrders, checkSlot, seedSlots,
} from '../ehr/orders.js';
import { checkCatalogue } from '../ehr/or-icu.js';
import { demoNow, tallinnDate, tallinnTimeToISO, addDays } from '../ehr/model.js';

const day = addDays(tallinnDate(demoNow), 1);
const at = clock => new Date(tallinnTimeToISO(`${day}T${clock}`)).toISOString();
const mr15 = 'machine-mr-15', mr3 = 'machine-mr-3';
const headId = 'imaging-mri-head', wholeId = 'imaging-mri-whole';
function fixture() {
  const config = structuredClone(defaultOrderConfig);
  config.imaging.push({ id: headId, label: 'Head MRI', modality: 'MRI', minutes: 20 }, { id: wholeId, label: 'Whole-body MRI', modality: 'MRI', minutes: 90 });
  const studies = studiesOf(config), head = studies.find(row => row.id === headId), whole = studies.find(row => row.id === wholeId);
  const slots = [mr15, mr3, 'machine-ct'].map((machineId, index) => ({ id: `hours-${index}`, machineId, studyId: index === 2 ? 'imaging-ct' : headId, date: day, from: '08:00', to: '14:00', status: 'Open' }));
  return { config, head, whole, book: { config, slots, imagingOrders: [], serviceOrders: [], imagingReports: [], staffUpdates: [] } };
}
const order = (studyId, machineId, minutes, extra = {}) => ({ id: 'IMG-machine', patientId: 'DEMO-private', studyId, modality: 'mr', status: 'ordered', scheduledAt: at('09:00'), machineId, minutes, ...extra });

test('machine catalogue validates modality and keeps MRI strengths selectable', () => {
  const { config, head } = fixture(), schema = orderCatalogues(config);
  assert.deepEqual(machinesOf(config, head).map(row => [row.id, row.fieldStrength]), [[mr15, '1.5 T'], [mr3, '3 T']]);
  assert.equal(machineOf(config, head).id, mr15);
  assert.equal(checkStudyMachine(head, mr3, config), mr3);
  assert.equal(checkStudyMachine(head, undefined, config), mr15);
  for (const id of ['machine-ct', 'missing', 4, {}]) assert.throws(() => checkStudyMachine(head, id, config), /compatible imaging machine/);
  assert.equal(checkCatalogue('machines', config.machines, schema).length, 6);
  assert.throws(() => checkCatalogue('machines', [{ label: 'Scanner', modality: 'Unknown' }], schema), /Modality/);
  assert.throws(() => checkCatalogue('machines', [{ label: 'Scanner', modality: 'MRI', fieldStrength: 'x'.repeat(121) }], schema), /Field strength/);
  assert.throws(() => checkCatalogue('machines', [config.machines[0], config.machines[0]], schema), /listed once/);
  assert.ok(seedSlots.some(row => row.machineId === mr15 && row.status === 'Open'));
  assert.ok(seedSlots.some(row => row.machineId === mr3 && row.status === 'Open'));
});

test('named MRI protocols inherit required screening once and retain explicit No answers', () => {
  const { config, head } = fixture(), questions = prerequisites(config, head);
  const generic = prerequisites(config, studiesOf(config).find(row => row.id === 'imaging-mr'));
  assert.equal(questions.filter(row => row.form === 'MRI').length, 5);
  assert.equal(generic.filter(row => row.form === 'MRI').length, 5, 'The generic MRI form is not duplicated');
  assert.throws(() => checkFieldValues({}, questions), /required/);
  const answers = Object.fromEntries(questions.filter(row => row.type === 'Yes/No').map(row => [row.label, false]));
  assert.equal(checkFieldValues(answers, questions)['Pacemaker or ICD'], false);
});

test('different studies share machine capacity using the booked duration and separate machines remain free', () => {
  const { config, head, whole, book } = fixture();
  book.imagingOrders.push(order(whole.id, mr15, 90));
  for (const clock of ['09:00', '09:20', '09:40', '10:00', '10:20']) assert.ok(!freeTimes(head, day, book, null, mr15).includes(at(clock)), `${clock} overlaps the 90-minute booked study`);
  assert.ok(freeTimes(head, day, book, null, mr15).includes(at('08:40')), 'A study may finish exactly when the next booking starts');
  assert.ok(freeTimes(head, day, book, null, mr15).includes(at('10:40')));
  assert.ok(freeTimes(head, day, book, null, mr3).includes(at('09:00')));
  assert.ok(!freeTimes(head, day, book).includes(at('09:00')), 'An omitted machine selects the first compatible resource');
  assert.throws(() => checkStudyTime(head, at('09:00'), book, null, mr15), error => error.status === 409);
  assert.equal(checkStudyTime(head, at('09:00'), book, null, mr3), at('09:00'));
  assert.ok(freeTimes(head, day, book, 'IMG-machine', mr15).includes(at('09:00')), 'Rescheduling excludes the order itself');
  assert.equal(studyOrders(head, book).length, 0, 'Unfiltered study queues remain study-specific');
  assert.equal(studyOrders(head, book, mr15)[0].order.studyId, whole.id, 'The machine calendar includes other protocols');
  config.imaging.find(row => row.id === whole.id).minutes = 20;
  assert.ok(!freeTimes(head, day, book, null, mr15).includes(at('10:20')), 'The booked duration snapshot survives later catalogue edits');
  book.imagingOrders = [order(head.id, mr15, 20)];
  assert.ok(freeTimes(whole, day, book, null, mr15).includes(at('09:30')), 'A short existing booking does not occupy a whole-body duration');
});

test('unassigned legacy bookings block every compatible machine without inventing an assignment', () => {
  const { config, head, whole, book } = fixture();
  const legacy = order(whole.id, undefined, undefined);
  book.imagingOrders.push(legacy);
  for (const machineId of [mr15, mr3]) {
    assert.ok(!freeTimes(head, day, book, null, machineId).includes(at('10:20')));
    assert.equal(studyOrders(head, book, machineId)[0].order.machineId, undefined);
  }
  const ct = studiesOf(config).find(row => row.id === 'imaging-ct');
  assert.ok(freeTimes(ct, day, book, null, 'machine-ct').includes(at('09:00')), 'An unknown MRI machine does not occupy CT');
  assert.equal(legacy.machineId, undefined);
});

test('mixed-duration protocols can start as soon as the shared machine becomes free', () => {
  const { head, whole, book } = fixture();
  head.minutes = 30;
  book.imagingOrders.push(order(whole.id, mr15, 40, { scheduledAt: at('10:00') }));
  assert.ok(freeTimes(head, day, book, null, mr15).includes(at('10:40')), 'A 30-minute protocol can follow a 40-minute booking immediately');
  assert.ok(!freeTimes(head, day, book, null, mr15).includes(at('10:35')));
  assert.equal(checkStudyTime(head, at('10:40'), book, null, mr15), at('10:40'));
});

test('public availability preserves hidden-patient capacity and outgoing orders use no local machine', () => {
  const { head, whole, book } = fixture();
  book.imagingOrders.push(order(whole.id, mr15, 90));
  const actual = freeTimes(head, day, book, null, mr15);
  const publicBook = { ...book, imagingOrders: [], busy: [{ id: 'IMG-machine', kind: 'imaging', at: at('09:00'), studyId: whole.id, machineId: mr15, minutes: 90 }] };
  assert.deepEqual(freeTimes(head, day, publicBook, null, mr15), actual);
  assert.ok(freeTimes(head, day, publicBook, null, mr3).includes(at('09:00')));
  publicBook.busy = [{ id: 'IMG-legacy', kind: 'imaging', at: at('09:00'), studyId: whole.id }];
  assert.ok(!freeTimes(head, day, publicBook, null, mr3).includes(at('10:20')), 'Old public capacity rows remain conservative');
  book.imagingOrders[0].destinationId = 'lakeside';
  assert.ok(freeTimes(head, day, book, null, mr15).includes(at('09:00')));
  assert.equal(studyOrders(head, book, mr15).length, 0);
});

test('per-machine hours intersect legacy study constraints and closed rows never reopen by fallback', () => {
  const { head, book } = fixture();
  const legacy = { id: 'legacy', studyId: head.id, date: day, from: '09:00', to: '12:00', status: 'Open' };
  book.slots.push(legacy);
  book.slots[0] = { ...book.slots[0], from: '10:00', to: '13:00' };
  assert.deepEqual(openingHours(head, day, book.slots, mr15), [{ from: '10:00', to: '12:00' }]);
  assert.deepEqual(openingHours(head, day, book.slots, mr3), [{ from: '09:00', to: '12:00' }]);
  assert.ok(!slotTimes(head, day, book.slots, mr15).includes(at('09:00')));
  legacy.status = 'Closed';
  assert.deepEqual(slotTimes(head, day, book.slots, mr15), [], 'Closing old study hours remains a study closure');
  legacy.status = 'Open';
  book.slots[0].status = 'Closed';
  assert.deepEqual(slotTimes(head, day, book.slots, mr15), [], 'Closing machine hours does not fall back to legacy hours');
  assert.ok(slotTimes(head, day, book.slots, mr3).length);
  assert.deepEqual(openingHours(head, day, [legacy], mr15), [{ from: '09:00', to: '12:00' }], 'A legacy-only day keeps its previous availability');
});

test('opening hours are validated per machine across protocols while old study openings can be restored', () => {
  const { head, whole, book } = fixture();
  book.slots = [{ id: 'machine', studyId: whole.id, machineId: mr15, date: day, from: '08:00', to: '10:00', status: 'Open' }];
  const request = { studyId: head.id, machineId: mr15, date: day, from: '09:00', to: '11:00' };
  assert.throws(() => checkSlot(request, book), error => error.status === 409);
  assert.equal(checkSlot({ ...request, machineId: mr3 }, book).machineId, mr3);
  assert.throws(() => checkSlot({ ...request, machineId: 'machine-ct' }, book), /compatible imaging machine/);
  assert.throws(() => checkSlot({ ...request, machineId: null }, book), /compatible imaging machine/);
  assert.equal(checkSlot({ ...request, machineId: mr3, to: '09:10' }, book).to, '09:10', 'Equipment hours are independent of protocol duration');
  assert.throws(() => checkSlot({ ...request, machineId: mr3, to: '08:00' }, book), /end after/);
  book.slots.push({ id: 'closed-study', studyId: head.id, date: day, from: '09:00', to: '11:00', status: 'Closed' });
  const restored = checkSlot({ studyId: head.id, date: day, from: '09:00', to: '11:00' }, book);
  assert.equal(restored.machineId, undefined);
  assert.deepEqual(openingHours(head, day, [...book.slots, restored], mr15), [{ from: '09:00', to: '10:00' }]);
});

test('service calendars retain their original study capacity and have no machine requirement', () => {
  const { config } = fixture(), study = studiesOf(config).find(row => row.id === 'services-seed-1');
  const book = { slots: [{ studyId: study.id, date: day, from: '09:00', to: '10:00', status: 'Open' }], busy: [{ id: 'service-1', studyId: study.id, kind: 'service', at: at('09:00') }] };
  assert.equal(machinesOf(config, study).length, 0);
  assert.equal(checkStudyMachine(study, null, config), null);
  assert.throws(() => checkStudyMachine(study, mr15, config), /Only imaging/);
  assert.ok(!freeTimes(study, day, book).includes(at('09:00')));
  assert.ok(freeTimes(study, day, book).includes(at('09:15')));
});
