import { fixture } from './ehr-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getWardBeds } from '../ehr/wards.js';
import { dischargeWarnings } from '../ehr/adt.js';
import { caseItems, documentSections, draftSections, draftDocument, priorSummaries, certificateOverlaps, transportCalendar, caseNotices, installDischarge, epicrisisCandidates, defaultSelection, documentParts, labFlag, medicationRows, medicationLine, labAnalyses, procedureLine } from '../ehr/discharge.js';
import { cdaDocument } from '../server/ehr-fhir.mjs';
import { patientRecords } from '../ehr/model.js';

const maya = 'DEMO-2048', leo = 'DEMO-2051', nora = 'DEMO-2062';

const recordOf = (data, id) => data.records.find(item => item.patient.id === id);
const summaryOf = (data, id, encounterId = 'current', kind = 'epicrisis') => recordOf(data, id).dischargeDocuments.find(item => !item.external && item.kind === kind && item.encounterId === encounterId);
// The rows a new summary starts with: every diagnosis, the first and last value of each abnormal test, every imaging report.
const partsOf = (data, id) => defaultSelection(epicrisisCandidates(recordOf(data, id), 'current'));
const filled = { course: 'Fluids, ramipril held.', recommendations: 'Family doctor review in one week.', anamnesis: 'Admitted with abdominal pain.', treatment: 'IV fluids.', condition: 'Stable, walking independently.', incapacity: 'None recorded.' };

test('the draft is compiled from diagnoses, events, abnormal results and home medicines', async () => {
  const app = await fixture();
  try {
    const record = recordOf((await (await app.as())()).data, maya);
    const items = caseItems(record, 'current');
    const sections = draftSections(items);
    // Diagnoses, laboratory results and imaging are rows chosen from the record, not text.
    assert.deepEqual(Object.keys(sections).filter(key => ['diagnoses', 'results'].includes(key)), []);
    const candidates = epicrisisCandidates(record, 'current'), chosen = defaultSelection(candidates);
    assert.deepEqual(candidates.diagnoses.map(item => item.kind).slice(0, 2), ['Main', 'Secondary'], 'Main diagnosis first');
    assert.equal(candidates.diagnoses[0].code, 'K80.2');
    const alt = candidates.labs.filter(row => row.testId === 'alt' && chosen.labIds.includes(row.id));
    assert.deepEqual(alt.map(row => [row.value, row.flag]), [[326, 'High'], [185, 'High']], 'First and last abnormal value across the ongoing November admission');
    assert.ok(!candidates.labs.some(row => row.testId === 'sodium' && chosen.labIds.includes(row.id)), 'Tests that stayed normal start unticked');
    assert.ok(candidates.imaging.some(row => row.title === 'Abdominal ultrasound' && /Cholelithiasis/.test(row.impression)), 'Imaging reports are rows');
    assert.doesNotMatch(sections.course, /Abdominal ultrasound|Gastroscopy/, 'The course repeats neither imaging nor procedures');
    // SIM14 5Pt5: a transfer reads as the ward it went to, without the bed (the patient reads the summary too).
    const moved = { ...record, events: [...record.events, { id: 'transfer-x', encounterId: 'current', time: record.encounters.find(item => item.id === 'current').start, type: 'encounter', label: 'Transferred', status: 'Done', wardTo: 'ICU', detail: 'ICU · Bed 1' }] };
    assert.match(draftSections(caseItems(moved, 'current')).course, /Transferred to ICU(?! · Bed)/);
    assert.match(draftSections(caseItems(record, 'current', 'autopsy'), 'autopsy').clinical, /Abdominal ultrasound: Cholelithiasis/, 'The autopsy referral still does');
    assert.match(medicationRows(record, 'current', 'epicrisis').map(medicationLine).join('\n'), /Amlodipine 5 mg · Oral · Once daily/);
    assert.ok(!Object.hasOwn(sections, 'medications'), 'The medicines are the list itself, not text to edit');
    assert.equal(sections.recommendations, '', 'Recommendations are written by the author');
    // One line per medicine: a dose that changed is left out, separate days stay separate, overlapping prescriptions merge.
    assert.match(sections.treatment, /^Sodium chloride 0\.9% · IV · Single administration · 09\/11\/2026, 18\/11\/2026–19\/11\/2026, 02\/12\/2026$/m, 'Medicines given during the stay');
    assert.match(sections.treatment, /^Paracetamol · Oral, IV, Nasogastric · 09\/11\/2026–16\/11\/2026, 18\/11\/2026–22\/11\/2026$/m);
    assert.match(sections.treatment, /^Ibuprofen 400 mg · Oral · Every 8 hours · 09\/11\/2026$/m, 'Clamped to the stay');
    assert.equal(sections.treatment.match(/^Omeprazole/gm).length, 1);
    // Procedures are rows chosen from the stay, all ticked to start with; they are no longer a text section.
    assert.ok(!Object.hasOwn(sections, 'procedures'));
    assert.match(candidates.procedures.map(procedureLine).join('\n'), /Gastroscopy/, 'A performed procedure counts while its report is pending');
    assert.deepEqual(chosen.procedureIds, candidates.procedures.map(row => row.id));
    assert.deepEqual([sections.incapacity, sections.condition], ['None recorded.', ''], 'Condition at discharge is written by the author');
    assert.match(epicrisisCandidates(record, 'previous').procedures.map(procedureLine).join('\n'), /Gastroscopy/);
    // Earlier summaries to copy from: other providers' (and signed summaries of other encounters).
    assert.deepEqual(priorSummaries(record, 'current').map(item => item.provider), ['Uku General Hospital']);
    const autopsy = draftSections(caseItems(record, 'current', 'autopsy'), 'autopsy');
    assert.match(autopsy.causeOfDeath, /^K80\.2/);
    // The death certificate starts the cause chain from the main diagnosis; b), c) and other conditions may stay empty.
    const death = draftSections(caseItems(record, 'current', 'death-certificate'), 'death-certificate');
    assert.match(death.causeA, /^K80\.2/);
    const deceased = { ...record, encounters: record.encounters.map(item => item.id === 'current' ? { ...item, dischargeDestination: 'Deceased' } : item) };
    assert.deepEqual(Object.keys(draftDocument({ kind: 'death-certificate', encounterId: 'current', sections: { ...death, timeOfDeath: '04.12.2026 09:40', causeB: '', causeC: '', otherConditions: '', causeD: 'K80.2', manner: 'Natural' }, sign: true }, deceased).sections).length, 7);
    assert.throws(() => draftDocument({ kind: 'death-certificate', encounterId: 'current', sections: { causeA: 'x' }, sign: false }, record), /recorded death/);
    // Validation shared by the form and the API.
    assert.throws(() => draftDocument({ kind: 'epicrisis', encounterId: 'current', sections: sections, sign: true, ...chosen }, record), error => /^Complete “.+” before signing.$/.test(error.message) && Boolean(error.section), 'Signing names the first empty section');
    assert.throws(() => draftDocument({ kind: 'epicrisis', encounterId: 'current', sections: filled, sign: true, ...chosen, diagnosisIds: [] }, record), error => error.section === 'diagnoses');
    assert.throws(() => draftDocument({ kind: 'epicrisis', encounterId: 'current', sections: filled, sign: true, ...chosen, labIds: [] }, record), error => error.section === 'labs', 'TEHIK: laboratory section is mandatory when tests were done');
    assert.throws(() => draftDocument({ kind: 'epicrisis', encounterId: 'current', sections: filled, sign: false, ...chosen, labIds: ['other-patient-row'] }, record), /recorded in this encounter/);
    assert.throws(() => draftDocument({ kind: 'epicrisis', encounterId: 'current', sections: filled, sign: false, ...chosen, imagingIds: [chosen.imagingIds[0], chosen.imagingIds[0]] }, record), /recorded in this encounter/);
    assert.throws(() => draftDocument({ kind: 'epicrisis', encounterId: 'current', sections: filled, sign: false }, record), /recorded in this encounter/, 'The row lists are required');
    assert.throws(() => draftDocument({ kind: 'epicrisis', encounterId: 'current', sections: filled, sign: false, ...chosen, procedureIds: ['other-procedure'] }, record), /recorded in this encounter/);
    assert.throws(() => draftDocument({ kind: 'epicrisis', encounterId: 'current', sections: { ...filled, procedures: 'Typed list' }, sign: false, ...chosen }, record), /document sections/, 'Procedures are no longer typed');
    assert.throws(() => draftDocument({ kind: 'autopsy', encounterId: 'current', sections: { clinical: 'x' }, sign: false, procedureIds: [] }, deceased), /Only a discharge summary/);
    const { procedureIds, ...withoutProcedures } = chosen;
    assert.deepEqual(draftDocument({ kind: 'epicrisis', encounterId: 'current', sections: filled, sign: true, ...withoutProcedures }, record).procedures, [], 'A client that sends no procedures lists none');
    assert.deepEqual(draftDocument({ kind: 'epicrisis', encounterId: 'current', sections: filled, sign: true, ...chosen, procedureIds: procedureIds.slice(0, 1) }, record).procedures.map(row => row.id), procedureIds.slice(0, 1));
    // A summary saved before procedures became rows still shows its text.
    const legacy = Object.fromEntries(documentParts({ kind: 'epicrisis', sections: { ...filled, procedures: '01/12/2026 Old gastroscopy' } }).map(([key, , html]) => [key, html]));
    assert.match(legacy.procedures, /Old gastroscopy/);
    // The author's diagnosis order is kept; laboratory rows keep the record's order whatever order they arrive in.
    const reordered = draftDocument({ kind: 'epicrisis', encounterId: 'current', sections: filled, sign: true, ...chosen, diagnosisIds: chosen.diagnosisIds.toReversed(), labIds: chosen.labIds.toReversed() }, record);
    assert.deepEqual(reordered.diagnoses.map(item => item.id), chosen.diagnosisIds.toReversed());
    assert.deepEqual(reordered.labs.map(item => item.id), candidates.labs.filter(row => chosen.labIds.includes(row.id)).map(row => row.id), 'Laboratory rows keep the record order: discipline, analysis, then time');
    // TEHIK section order, with the rows between the narrative sections.
    assert.deepEqual(documentParts({ kind: 'epicrisis', ...reordered }).map(([key]) => key), ['diagnoses', 'anamnesis', 'procedures', 'imaging', 'labs', 'course', 'treatment', 'condition', 'recommendations', 'medications', 'incapacity']);
    assert.throws(() => draftDocument({ kind: 'epicrisis', encounterId: 'current', sections: { other: 'x' }, sign: false }, record), /document sections/);
    assert.throws(() => draftDocument({ kind: 'autopsy', encounterId: 'current', sections: { clinical: 'x' }, sign: false }, record), /recorded death/);
    assert.throws(() => draftDocument({ kind: 'epicrisis', encounterId: 'nope', sections: {}, sign: false }, record), /encounter/);
    assert.throws(() => draftDocument({ sections: filled, sign: false }, record, { kind: 'epicrisis', encounterId: 'current', status: 'Signed' }), /cannot return to draft/);
  } finally { await app.close(); }
});

test('a draft is shared by doctors, the signer amends it with version checks and revisions; discharge warns until signed', async () => {
  const app = await fixture();
  try {
    const alex = await app.as(), sam = await app.as('demo-siim');
    let data = (await alex()).data;
    const parts = partsOf(data, leo);
    assert.ok(dischargeWarnings(recordOf(data, leo), 'current').some(item => item.kind === 'summary'), 'No signed summary yet');
    const warned = await alex(`/patients/${leo}/encounters/current/discharge`, 'POST', { destination: 'Home' });
    assert.equal(warned.status, 409);
    assert.ok(warned.data.warnings.some(item => item.kind === 'summary'));
    for (const user of ['demo-jaana', 'demo-kai']) assert.equal((await (await app.as(user))('/discharge-documents', 'POST', { patientId: leo, encounterId: 'current', kind: 'epicrisis', ...parts, sections: filled, sign: false })).status, 403, user);
    const created = await alex('/discharge-documents', 'POST', { patientId: leo, encounterId: 'current', kind: 'epicrisis', ...parts, sections: { ...filled, recommendations: '' }, sign: false });
    assert.equal(created.status, 200);
    let summary = summaryOf(created.data, leo);
    assert.deepEqual([summary.status, summary.version, summary.author], ['Draft', 1, 'Andres Mägi']);
    const nurse = await app.as('demo-jaana');
    assert.equal(summaryOf((await nurse()).data, leo), undefined, 'A nurse does not see the doctor\'s unsigned draft');
    assert.equal((await alex('/discharge-documents', 'POST', { patientId: leo, encounterId: 'current', kind: 'epicrisis', ...parts, sections: filled, sign: false })).status, 409, 'One summary per encounter');
    assert.equal((await alex(`/discharge-documents/${summary.id}`, 'PUT', { ...parts, sections: { ...filled, recommendations: '' }, sign: true, expectedVersion: 1 })).status, 400, 'Every section before signing');
    // Another doctor continues the draft; the author stays the author.
    const continued = await sam(`/discharge-documents/${summary.id}`, 'PUT', { ...parts, sections: filled, sign: false, expectedVersion: 1 });
    assert.equal(continued.status, 200);
    summary = summaryOf(continued.data, leo);
    assert.deepEqual([summary.status, summary.version, summary.author, summary.updatedBy], ['Draft', 2, 'Andres Mägi', 'Siim Pärn']);
    const signed = await alex(`/discharge-documents/${summary.id}`, 'PUT', { ...parts, sections: filled, sign: true, expectedVersion: 2 });
    assert.equal(signed.status, 200);
    summary = summaryOf(signed.data, leo);
    assert.deepEqual([summary.status, summary.version, Boolean(summary.signedAt), summary.signedById], ['Signed', 3, true, 'demo-andres']);
    assert.equal(summaryOf((await nurse()).data, leo)?.status, 'Signed', 'Once signed, the nurse sees it');
    assert.equal((await sam(`/discharge-documents/${summary.id}`, 'PUT', { ...parts, sections: { ...filled, condition: 'Changed.' }, sign: true, expectedVersion: 3 })).status, 403, 'Only the signer amends');
    assert.deepEqual([summary.diagnoses[0].code, summary.labs.length, Object.hasOwn(summary.sections, 'results')], ['N17.9', parts.labIds.length, false], 'Rows are stored with the document');
    assert.ok(!dischargeWarnings(recordOf(signed.data, leo), 'current').some(item => item.kind === 'summary'), 'Signed: no warning');
    assert.ok(recordOf(signed.data, leo).events.some(event => event.label === 'Discharge summary signed'));
    const stale = await alex(`/discharge-documents/${summary.id}`, 'PUT', { ...parts, sections: filled, sign: true, expectedVersion: 1 });
    assert.deepEqual([stale.status, stale.data.code], [409, 'version_conflict']);
    assert.equal((await alex(`/discharge-documents/${summary.id}`, 'PUT', { ...parts, sections: filled, sign: true, expectedVersion: 3 })).status, 400, 'No changes');
    assert.equal((await alex(`/discharge-documents/${summary.id}`, 'PUT', { ...parts, sections: filled, sign: false, expectedVersion: 3 })).status, 400, 'Signed stays signed');
    assert.equal((await alex(`/discharge-documents/${summary.id}`, 'PUT', { ...parts, sections: filled, sign: true, expectedVersion: 3, diagnosisIds: parts.diagnosisIds.toReversed() })).status, 200, 'Reordering the diagnoses is an amendment');
    const amended = await alex(`/discharge-documents/${summary.id}`, 'PUT', { ...parts, sections: { ...filled, recommendations: 'Family doctor review in three days.' }, sign: true, expectedVersion: 4 });
    summary = summaryOf(amended.data, leo);
    assert.deepEqual([summary.version, summary.sections.recommendations, Boolean(summary.amendedAt)], [5, 'Family doctor review in three days.', true]);
    const history = (await alex(`/patients/${leo}/history`)).data.history.filter(item => item.entityId === summary.id);
    assert.deepEqual(history.map(item => item.action), ['epicrisis.amended', 'epicrisis.amended', 'epicrisis.signed', 'epicrisis.updated', 'epicrisis.drafted']);
    assert.equal(history[0].before.sections.recommendations, filled.recommendations, 'The earlier signed text is kept');
    assert.ok(history.every(item => !item.canRevert), 'Signed documents are amended, not reverted');
  } finally { await app.close(); }
});

test('interim summaries: several per ongoing stay, summary rows, current medicines, and a starting point for the discharge summary', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    let data = (await alex()).data;
    const parts = partsOf(data, leo), { incapacity, ...sections } = filled;
    const record = recordOf(data, leo), items = caseItems(record, 'current', 'interim');
    assert.ok(!items.some(item => item.section === 'incapacity'), 'An interim summary has no incapacity section');
    const current = record.medications.filter(item => ['Active', 'Paused'].includes(item.status)), medicines = medicationRows(record, 'current', 'interim');
    assert.ok(current.length);
    assert.deepEqual(medicines.map(item => item.name.split(' ')[0]), current.map(item => item.name.split(' ')[0]), 'Current medicines come from the hospital prescriptions');
    // The discharge summary starts from an interim one by section key.
    assert.ok(documentSections.interim.every(([key]) => documentSections.epicrisis.some(([other]) => other === key)));
    const first = await alex('/discharge-documents', 'POST', { patientId: leo, encounterId: 'current', kind: 'interim', ...parts, sections, sign: true });
    assert.equal(first.status, 200, JSON.stringify(first.data));
    assert.deepEqual(recordOf(first.data, leo).dischargeDocuments.find(doc => doc.kind === 'interim').medications.map(row => row.name), medicines.map(row => row.name), 'Signing keeps a copy of the current medicines');
    const second = await alex('/discharge-documents', 'POST', { patientId: leo, encounterId: 'current', kind: 'interim', ...parts, sections, sign: false });
    assert.equal(second.status, 200, 'A stay may have several interim summaries');
    data = second.data;
    const interims = recordOf(data, leo).dischargeDocuments.filter(item => item.kind === 'interim');
    assert.deepEqual(interims.map(item => item.status).sort(), ['Draft', 'Signed']);
    assert.equal(interims.find(item => item.status === 'Signed').signedBy, 'Andres Mägi');
    assert.equal(documentParts(interims[0])[0][0], 'diagnoses', 'Interim summaries list diagnoses as rows');
    const signedEvent = recordOf(data, leo).events.find(event => event.label === 'Interim summary signed');
    assert.ok(recordOf(data, leo).dischargeDocuments.some(doc => doc.id === signedEvent.documentId && doc.kind === 'interim'), 'The chart entry leads to its document');
    assert.equal(signedEvent.category, 'notes');
    assert.ok(dischargeWarnings(recordOf(data, leo), 'current').some(item => item.kind === 'summary'), 'An interim summary does not replace the discharge summary');
    assert.equal((await alex('/discharge-documents', 'POST', { patientId: maya, encounterId: 'previous', kind: 'interim', ...partsOf(data, maya), sections, sign: false })).status, 400, 'Only during an ongoing stay');
  } finally { await app.close(); }
});

test('a case closes separately from discharge and sends demo registry messages', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    assert.equal((await alex(`/patients/${maya}/encounters/previous/close-case`, 'POST', {})).status, 409, 'Seeded completed cases are closed');
    assert.equal((await alex(`/patients/${leo}/encounters/current/close-case`, 'POST', {})).status, 409, 'Not discharged yet');
    // Discharged without a summary: the case stays open and cannot close until the summary is signed.
    let data = (await alex(`/patients/${leo}/encounters/current/discharge`, 'POST', { destination: 'Home', confirmWarnings: true })).data;
    const parts = partsOf(data, leo);
    assert.deepEqual(caseNotices(data.records, data.currentUser, data).filter(item => item.kind === 'openCase').map(item => item.patientId), [leo], 'The open case notifies Leo\'s care team');
    assert.equal((await alex(`/patients/${leo}/encounters/current/close-case`, 'POST', {})).data.error, 'Sign the discharge summary before closing the case.');
    data = (await alex('/discharge-documents', 'POST', { patientId: leo, encounterId: 'current', kind: 'epicrisis', ...parts, sections: filled, sign: true })).data;
    const summary = summaryOf(data, leo);
    const closed = await alex(`/patients/${leo}/encounters/current/close-case`, 'POST', {});
    assert.equal(closed.status, 200);
    const closure = recordOf(closed.data, leo).caseClosures[0];
    assert.deepEqual(closure.submissions.map(item => [item.registry, item.documentId, item.status]), [['Health information system', summary.id, 'Sent (demo)']]);
    assert.match(closure.submissions[0].messageId, /^TIS-DEMO-\d{6}$/);
    assert.ok(recordOf(closed.data, leo).events.some(event => event.label === 'Case closed' && event.detail.includes(closure.submissions[0].messageId)));
    assert.equal((await alex(`/patients/${leo}/encounters/current/close-case`, 'POST', {})).status, 409, 'Already closed');
    // An amendment after closure is sent again.
    const amended = await alex(`/discharge-documents/${summary.id}`, 'PUT', { ...parts, sections: { ...filled, course: 'Corrected course.' }, sign: true, expectedVersion: 1 });
    assert.deepEqual(recordOf(amended.data, leo).caseClosures[0].submissions.map(item => item.document), ['Discharge summary', 'Amended discharge summary']);
  } finally { await app.close(); }
});

test('a recorded death offers an autopsy referral and mortuary transport; transport is a calendar', async () => {
  const app = await fixture();
  try {
    const alex = await app.as(), jamie = await app.as('demo-jaana');
    const autopsy = sign => ({ patientId: maya, encounterId: 'current', kind: 'autopsy', sections: { clinical: 'Gallstone disease.', causeOfDeath: 'K80.2', question: 'Cause of death?' }, sign });
    assert.equal((await alex('/discharge-documents', 'POST', autopsy(true))).status, 400, 'Not before death');
    const living = { patientId: maya, mode: 'Mortuary vehicle', from: 'Ward 4B', to: 'Mortuary', time: '2026-12-04T13:00:00+02:00' };
    assert.equal((await jamie('/transports', 'POST', living)).status, 400, 'Mortuary vehicle only after death');
    const booked = await jamie('/transports', 'POST', { ...living, mode: 'Wheelchair', to: 'Radiology' });
    assert.equal(booked.status, 200, 'Nurses book transport');
    // A repeat (to dialysis on Mon/Wed/Fri) books one transport per weekday at the same time.
    assert.equal((await jamie('/transports', 'POST', { ...living, mode: 'Taxi', to: 'Dialysis', repeat: { count: 13, weekdays: [1, 3, 5] } })).status, 400);
    const repeated = await jamie('/transports', 'POST', { ...living, mode: 'Taxi', to: 'Dialysis', time: '2026-12-07T07:00:00+02:00', repeat: { count: 3, weekdays: [1, 3, 5] } });
    assert.equal(repeated.status, 200, JSON.stringify(repeated.data));
    assert.deepEqual(repeated.data.records.find(record => record.patient.id === maya).transports.filter(item => item.mode === 'Taxi').map(item => item.time), ['2026-12-07T05:00:00.000Z', '2026-12-09T05:00:00.000Z', '2026-12-11T05:00:00.000Z']);
    assert.equal((await (await app.as('demo-kai'))('/transports', 'POST', { ...living, mode: 'Wheelchair' })).status, 403, 'Students do not');
    await alex(`/patients/${maya}/encounters/current/discharge`, 'POST', { destination: 'Deceased', confirmWarnings: true });
    assert.equal((await alex('/transports', 'POST', { ...living, mode: 'Stretcher' })).status, 400, 'A deceased patient goes by mortuary vehicle');
    const automatic = recordOf((await alex('/workspace')).data, maya).dischargeDocuments.find(doc => doc.kind === 'autopsy' && doc.encounterId === 'current');
    assert.equal(automatic.status, 'Draft', 'Death automatically creates a referral for clinical review');
    const signed = await alex(`/discharge-documents/${automatic.id}`, 'PUT', { sections: autopsy(true).sections, sign: true, expectedVersion: automatic.version });
    assert.equal(signed.status, 200);
    assert.match(summaryOf(signed.data, maya, 'current', 'autopsy').sentTo.messageId, /^PAT-DEMO-/);
    assert.equal((await alex('/discharge-documents', 'POST', autopsy(false))).status, 409, 'One autopsy referral per case');
    const mortuary = await alex('/transports', 'POST', living);
    assert.equal(mortuary.status, 200);
    const transports = recordOf(mortuary.data, maya).transports;
    const calendar = transportCalendar(transports);
    assert.equal(calendar.length, 7);
    assert.deepEqual(calendar[0].items.map(item => item.mode), ['Wheelchair', 'Mortuary vehicle']);
    const [first] = transports;
    assert.equal((await jamie(`/transports/${first.id}/status`, 'POST', { status: 'Done', expectedVersion: 2 })).status, 409, 'Version check');
    for (const [index, status] of ['Accepted', 'Departed', 'Done'].entries()) assert.equal((await jamie(`/transports/${first.id}/status`, 'POST', { status, expectedVersion: index + 1 })).status, 200);
    assert.equal((await jamie(`/transports/${first.id}/status`, 'POST', { status: 'Cancelled', expectedVersion: 4 })).status, 409, 'Completed transport stays closed');
    // Closing the case also sends a death notice.
    const closed = await alex(`/patients/${maya}/encounters/current/close-case`, 'POST', {});
    assert.equal(closed.status, 409, 'The discharge summary is still unsigned');
  } finally { await app.close(); }
});

test('incapacity for work certificates check the demo Health Insurance Fund for overlaps', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    const body = (patientId, start, extra = {}) => ({ patientId, encounterId: 'current', type: 'Sick leave', start, diagnosisCode: 'N17.9', ...extra });
    let data = (await alex()).data;
    assert.equal(certificateOverlaps(recordOf(data, leo), '2026-12-01').length, 1, 'Leo has an open certificate from his family doctor');
    assert.equal((await alex('/work-certificates', 'POST', body(leo, '2026-12-05'))).status, 400, 'Not in the future');
    assert.equal((await alex('/work-certificates', 'POST', body(leo, '2026-11-27', { diagnosisCode: 'X99.9' }))).status, 400);
    assert.equal((await (await app.as('demo-jaana'))('/work-certificates', 'POST', body(maya, '2026-12-02'))).status, 403);
    const overlap = await alex('/work-certificates', 'POST', body(leo, '2026-11-27'));
    assert.deepEqual([overlap.status, overlap.data.code, overlap.data.overlaps[0].id], [409, 'certificate_overlap', 'ext-tvl-leo']);
    const opened = await alex('/work-certificates', 'POST', body(leo, '2026-11-27', { confirmOverlap: true }));
    assert.equal(opened.status, 200);
    const certificate = recordOf(opened.data, leo).workCertificates.at(-1);
    assert.deepEqual([certificate.status, certificate.overlapConfirmed], ['Active', true]);
    assert.match(certificate.messageId, /^HIF-DEMO-/);
    data = (await alex('/work-certificates', 'POST', body(maya, '2026-12-02', { diagnosisCode: 'K80.2' }))).data;
    const own = recordOf(data, maya).workCertificates[0];
    assert.equal((await alex('/work-certificates', 'POST', body(maya, '2026-12-03', { diagnosisCode: 'K80.2' }))).status, 409, 'Overlaps the first');
    const close = end => alex(`/work-certificates/${own.id}/close`, 'POST', { end, expectedVersion: 1 });
    assert.equal((await close('2026-12-01')).status, 400, 'Not before the start');
    assert.equal((await close('2026-12-05')).status, 400, 'Not in the future');
    const closed = await close('2026-12-04');
    assert.deepEqual([recordOf(closed.data, maya).workCertificates[0].status, recordOf(closed.data, maya).workCertificates[0].end], ['Closed', '2026-12-04']);
    assert.equal((await alex(`/work-certificates/${own.id}/cancel`, 'POST', { expectedVersion: 2 })).status, 409, 'Closed stays closed');
    assert.equal((await alex('/work-certificates/ext-tvl-leo/cancel', 'POST', {})).status, 400, 'Other providers are read-only');
    assert.equal((await alex('/work-certificates', 'POST', body(maya, '2026-12-05', { diagnosisCode: 'K80.2' }))).status, 400);
  } finally { await app.close(); }
});

test('case notifications follow the user settings; referral priorities are configurable; reset clears discharge data', async () => {
  const app = await fixture();
  try {
    const alex = await app.as();
    let data = (await alex()).data;
    // Nora has an open clinic visit; admitting her notifies the responsible doctor.
    const bed = getWardBeds('4b', data.records, data.bedStatuses).find(item => !item.patient && item.status === 'Available').label.replace('Bed ', '');
    data = (await alex(`/patients/${nora}/encounters`, 'POST', { type: 'Inpatient', ward: 'Ward 4B', bed, reason: 'Observation', responsibleUserId: 'demo-andres' })).data;
    assert.deepEqual(caseNotices(data.records, data.currentUser, data).map(item => [item.kind, item.patientId]), [['admittedOutpatient', nora]]);
    assert.equal((await alex('/case-notifications', 'PUT', { admittedOutpatient: 'no', longOutpatient: true, openCase: true })).status, 400);
    data = (await alex('/case-notifications', 'PUT', { admittedOutpatient: false, longOutpatient: true, openCase: true })).data;
    assert.equal(data.currentUser.caseNotifications.admittedOutpatient, false);
    assert.deepEqual(caseNotices(data.records, data.currentUser, data), []);
    const long = { patient: { id: 'X' }, encounters: [{ id: 'v', type: 'Outpatient', status: 'Active', start: '2026-10-01T08:00:00+03:00', responsibleUserId: 'demo-andres' }] };
    assert.deepEqual(caseNotices([long], { id: 'demo-andres' }, { teams: [], assignments: [] }).map(item => item.kind), ['longOutpatient']);
    // Referral priorities: an administrator sets how soon each one is due.
    assert.equal((await alex('/admin/settings/referralHoursUrgent', 'PUT', { value: 4 })).status, 200);
    data = (await alex('/referrals', 'POST', { patientId: leo, encounterId: 'current', targetType: 'specialty', targetId: 'cardiology', priority: 'Urgent', question: 'Rhythm review, please.' })).data;
    const referral = data.referrals.at(-1);
    assert.equal(Date.parse(referral.dueAt) - Date.parse(referral.createdAt), 4 * 3600000);
    // Reset removes discharge documents but keeps notification settings.
    await alex('/discharge-documents', 'POST', { patientId: leo, encounterId: 'current', kind: 'epicrisis', ...partsOf(data, leo), sections: filled, sign: false });
    await alex('/transports', 'POST', { patientId: leo, mode: 'Sitting', from: 'Ward 4B', to: 'Home', time: '2026-12-04T14:00:00+02:00' });
    data = (await alex('/reset', 'POST', { reason: 'Test reset' })).data;
    assert.deepEqual(recordOf(data, leo).dischargeDocuments.map(item => item.id), ['ext-leo-2025'], 'Other providers\' summaries stay');
    assert.deepEqual(recordOf(data, leo).transports, []);
    assert.equal(data.currentUser.caseNotifications.admittedOutpatient, false);
  } finally { await app.close(); }
});

test('discharge medicine compilation flags a home medicine currently held in hospital', () => {
  const record = structuredClone(patientRecords[0]);
  const medicine = record.medications.find(item => item.drugId === 'amlodipine');
  medicine.status = 'Paused';
  medicine.holds = [{ from: '2026-12-04T10:30:00+02:00', reason: 'Pending attending review', by: 'Andres' }];
  const sections = draftSections(caseItems(record, 'current'));
  assert.match(medicationRows(record, 'current', 'epicrisis').map(medicationLine).join('\n'), /Amlodipine.*Paused: Pending attending review/);
  assert.match(sections.treatment, /Amlodipine.*Paused: Pending attending review/);
});

test('explicit field refresh fetches current data and undo restores authored text', async () => {
  const updated = structuredClone(patientRecords[0]);
  const medicine = updated.medications.find(item => item.drugId === 'amlodipine');
  medicine.status = 'Paused'; medicine.holds = [{ reason: 'Pending attending review' }];
  let active = patientRecords[0], click, reads = 0;
  const area = { value: 'Authored discharge instructions', isConnected: true }, undo = { hidden: true };
  const form = { dataset: { kind: 'epicrisis', encounter: 'current' }, querySelector: () => area };
  const oldDocument = globalThis.document, oldListener = globalThis.addEventListener;
  globalThis.document = { head: { append() {} }, createElement: () => ({}) };
  globalThis.addEventListener = () => {};
  const eventTarget = dataset => ({ dataset, disabled: false, hidden: false, hasAttribute: () => false, closest() { return this; } });
  try {
    installDischarge({ root: { addEventListener(type, handler) { if (type === 'click') click = handler; } }, dialog: { addEventListener() {}, querySelector: selector => selector === '#epi-form' ? form : selector.includes('data-epi-undo') ? undo : area }, record: () => active,
      api: async route => { assert.equal(route, 'workspace'); reads++; return { records: [updated] }; }, applyWorkspace: data => { active = data.records[0]; } });
    await click({ target: eventTarget({ epiRefresh: 'treatment' }) });
    assert.equal(reads, 1);
    assert.match(area.value, /Amlodipine.*Paused: Pending attending review/);
    assert.equal(undo.hidden, false);
    const undoTarget = eventTarget({ epiUndo: 'treatment' });
    click({ target: undoTarget });
    assert.equal(area.value, 'Authored discharge instructions');
    assert.equal(undoTarget.hidden, true);
  } finally { globalThis.document = oldDocument; globalThis.addEventListener = oldListener; }
});

test('anamnesis uses eligible stay histories, linked ED notes and triage without importing plans', () => {
  const record = structuredClone(patientRecords[0]);
  const time = '2026-11-09T07:30:00+02:00';
  record.encounters.push({ id: 'ED', start: time, type: 'Emergency', reason: 'Reason on arrival' });
  record.emergency = [{ encounterId: 'ED', transfer: { admissionId: 'current' }, triage: { time, complaint: 'Triage complaint' } }];
  const note = { kind: 'medical-history', time, encounterId: 'ED', author: 'Demo', status: 'Signed', version: 1, body: 'Excluded history' };
  record.notes = [
    { ...note, encounterId: 'previous' }, { ...note, status: 'Voided' }, { ...note, status: 'Draft' },
    { ...note, status: 'Awaiting signature' }, { ...note, audience: 'author-and-named' },
    { ...note, kind: 'emergency', body: 'Presenting complaint: Pain since yesterday.\nInvestigations: Scan\nDisposition:\nTo ward.' },
    { ...note, kind: 'admission', time: '2026-11-09T08:30:00+02:00', encounterId: 'current', body: 'Ward admission.' },
  ];
  const history = () => draftSections(caseItems(record, 'current')).anamnesis;
  assert.equal(history(), 'Presenting complaint: Pain since yesterday.');
  record.notes.push({ ...note, body: 'Kaebused:\nPeavalu.\n\nHaiguse anamnees:\nEilsest valu.\n\nVarasemad haigused:\nMigreen.\nHinnang ja plaan: Uuringud' });
  assert.equal(history(), 'Eilsest valu.\n\nVarasemad haigused:\nMigreen.', 'No attribution, complaints or own heading');
  record.notes.push({ ...note, encounterId: 'current', time: '2026-11-09T10:00:00+02:00', title: 'Ward history',
    body: 'History of present illness: Clarified on the ward.\nAssessment and plan: Exclude plan.' });
  record.notes.push({ ...note, encounterId: 'current', time: '2026-11-09T11:00:00+02:00', status: 'Draft' });
  assert.equal(history(), 'Clarified on the ward.');
  record.notes = record.notes.slice(0, 5);
  assert.match(history(), /Triage complaint$/);
  record.emergency[0].transfer.cancelledAt = time;
  assert.doesNotMatch(history(), /Triage complaint|Excluded history|Reason on arrival/);
});

test('summary tables keep blood count variants and samples separate, even with partial selections', () => {
  const record = structuredClone(patientRecords[0]);
  const sample = (id, date, ids) => ids.map(testId => ({ id: id + testId, resultId: id, encounterId: 'current', testId, value: 1, time: '2026-11-' + date + 'T09:00:00+02:00' }));
  record.observations = [
    ...sample('a', '12', ['hb', 'wbc', 'plt']), ...sample('b', '11', ['hb', 'wbc', 'neut']),
    ...sample('c', '12', ['hb', 'wbc', 'neut', 'ret']), ...sample('d', '13', ['hb', 'wbc', 'plt']),
  ];
  const candidates = epicrisisCandidates(record, 'current');
  assert.deepEqual(defaultSelection(candidates).labIds.filter(id => id.endsWith('hb')), ['bhb', 'dhb']);
  const labs = candidates.labs.filter(row => row.testId === 'hb');
  const html = documentParts({ kind: 'epicrisis', labs }).find(([key]) => key === 'labs')[2];
  assert.equal(html.match(/<table/g).length, 3);
  assert.match(html, /CBC · Full blood count[\s\S]*CBC-5Diff · Full blood count with differential[\s\S]*CBC-5Diff-Ret/);
  assert.equal(html.match(/09:00/g).length, 4);
  assert.doesNotMatch(html, /<input|White blood cell/);
});

test('each laboratory row carries its own flag: critical, high, low or none', () => {
  assert.deepEqual([labFlag('potassium', 6.7), labFlag('potassium', 5.4), labFlag('potassium', 3.1), labFlag('potassium', 4.2)].map(Boolean), [true, true, true, false]);
  assert.equal(labFlag('potassium', 6.7), 'Critical');
  assert.equal(labFlag('potassium', 4.2), '');
});

test('laboratory rows are grouped by discipline and analysis, and the CDA nests them the same way', () => {
  const record = structuredClone(patientRecords[0]), at = '2026-12-05T08:17:00+02:00';
  record.observations.push(...[['hb', 101], ['wbc', 7], ['plt', 210], ['sodium', 139], ['potassium', 4.4], ['creatinine', 88], ['tsh', 2.1]].map(([testId, value]) => ({ id: `T-${testId}`, encounterId: 'current', testId, value, time: at })));
  const rows = epicrisisCandidates(record, 'current').labs.filter(row => row.id.startsWith('T-'));
  // A partial panel still reports under its name; a test outside every panel is its own analysis.
  assert.deepEqual(labAnalyses(rows).map(([discipline, analyses]) => [discipline, analyses.map(items => [items[0].panel, items.map(row => row.testId)])]), [
    ['Haematology', [['Full blood count', ['hb', 'wbc', 'plt']]]],
    ['Clinical chemistry', [['Renal panel', ['sodium', 'potassium', 'creatinine']]]],
    ['Immunology', [['Thyroid-stimulating hormone', ['tsh']]]],
  ]);
  const doc = { id: 'EPI-T', kind: 'epicrisis', encounterId: 'current', author: 'Andres Mägi', signedAt: at, sections: Object.fromEntries(documentSections.epicrisis.map(([key]) => [key, 'Reviewed.'])), diagnoses: [], procedures: [{ id: 'P', time: at, label: 'Gastroscopy', code: 'UJD02' }], imaging: [], labs: rows, medications: medicationRows(record, 'current', 'epicrisis') };
  const xml = cdaDocument(record, doc);
  assert.match(xml, /<title>Anamnesis<\/title>.*<title>Procedures \(NCSP codes\)<\/title><text><paragraph>\d\d\/\d\d\/\d{4} Gastroscopy \(NCSP UJD02\)<\/paragraph><\/text>.*<title>Imaging<\/title>/s);
  assert.match(cdaDocument(record, { ...doc, procedures: undefined, sections: { ...doc.sections, procedures: 'Old typed list' } }), /<title>Procedures \(NCSP codes\)<\/title><text><paragraph>Old typed list/);
  assert.equal(xml.match(/<organizer classCode="BATTERY"/g).length, 3, 'One organizer per analysis');
  assert.match(xml, /<title>Haematology<\/title>[\s\S]*displayName="Full blood count"[\s\S]*displayName="Haemoglobin"[\s\S]*<value [^>]*xsi:type="PQ" value="101" unit="g\/L"\/><interpretationCode code="L"/);
  assert.match(xml, /<title>Medications at discharge<\/title><text><paragraph>Amlodipine 5 mg · Oral · Once daily/);
  assert.equal(xml.match(/<title>Recommendations and follow-up<\/title>/g).length, 1);
});

test('SIM13 5D3: the procedures section lists every procedure an operation note records, not only the ordered one', () => {
  const record = structuredClone(patientRecords.find(item => item.patient.id === maya));
  record.events.push({ id: 'operation-T', encounterId: 'current', time: '2026-12-03T14:10:00+02:00', type: 'procedure', label: 'Coronary angiography', status: 'Done', operationId: 'T', procedureCodes: ['FYA00', 'FNG05'] });
  const text = epicrisisCandidates(record, 'current').procedures.map(procedureLine).join('\n');
  assert.match(text, /Coronary angiography \(NCSP FYA00\)/);
  assert.match(text, /Percutaneous coronary intervention with stent \(NCSP FNG05\)/);
});
