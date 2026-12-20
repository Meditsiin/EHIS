import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { helpArticle } from '../ehr/ops.js';
import { readWorkflows, workflowManual } from '../server/ehr-workflows.mjs';
import { chatGuide, handbookTopics, selectedProcedures } from '../server/ehr-chat-guide.mjs';
import { workflowSettings } from '../server/ehr-chat-reference.mjs';
import { defaultOrderConfig } from '../ehr/orders.js';
import { chatActions, chatProposal } from '../ehr/chat-actions.js';

const articles = readWorkflows();
const handbook = workflowManual(articles);
const ask = (question, previous = '', role = 'doctor', language = 'en') =>
  chatGuide({ role, baseRoles: [role], roles: [role] }, language, question, previous ? [{ question: previous }] : [], 'chart', () => ({}));

test('each clinical task has a concise, indexed procedure, independent of the private workbooks', () => {
  const ids = new Set(articles.flatMap(item => item.tasks));
  assert.deepEqual([...ids].sort((a, b) => a - b), Array.from({ length: 192 }, (_, i) => i + 1));
  assert.doesNotMatch(handbook, /<!--|\.xlsx|C:\\Users|ehr-.*simulation\.json/i);
  for (const { heading, group, steps, keywords } of articles) {
    assert.ok(group && heading && keywords);
    const lines = steps.split('\n');
    assert.ok(lines.length >= 3 && lines.length <= 6, heading);
    lines.forEach((line, index) => assert.ok(line.startsWith((index + 1) + '. '), heading));
    assert.ok(steps.split(/\s+/).length <= 140, heading);
  }
});

test('Help collapses the manual and workflow guide with a unique anchor for every searchable heading', () => {
  const manual = readFileSync(new URL('../docs/kasutusjuhend.md', import.meta.url), 'utf8');
  for (const [id, markdown] of [['manual', manual], ['workflows', handbook]]) {
    const html = helpArticle(id, markdown);
    assert.ok(html.includes('<details id='));
    assert.doesNotMatch(html, /<details[^>]* open/);
    assert.equal(html.match(/<details /g).length, html.match(/<\/details>/g).length);
    const anchors = [...html.matchAll(/ id="(doc-[^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(anchors).size, markdown.match(/^#{1,4} /gm).length);
    if (id === 'workflows') {
      assert.equal(html.match(/<ol>/g).length, articles.length);
      assert.equal(html.match(/<summary>/g).length, new Set(articles.map(a => a.category)).size + articles.length);
    }
  }
});

test('common questions retrieve the specific task first across roles and languages', () => {
  for (const [question, heading] of [
    ['How do I add a patient?', /Uue patsiendi/],
    ['Kuidas lisada uut patsienti?', /Uue patsiendi/],
    ['How can I register a patient without a personal code?', /isikukoodita/],
    ['How do I add a new entry?', /Uus kanne/],
    ['Kuidas lisada uus kanne?', /Uus kanne/],
    ['How to order labs?', /Analüüside tellimine/],
    ['Kuidas ma tellin patsiendile ambulatoorselt analyyse?', /Vastuvõtueelne/],
    ['How can I record a Child-Pugh score?', /Skoori lisamine/],
    ['How do I create a new score?', /Uue skoori loomine/],
    ['Kuidas luua uus skoor?', /Uue skoori loomine/],
    ['How do I add a diagnosis?', /Diagnoos ja/],
    ['How do I discharge a patient?', /Tegelik väljakirjutamine/],
    ['How do I book dialysis?', /dialüüsi luba/],
    ['Kuidas väljastada digiretsept?', /digiretsept/],
    ['How do I document a transfusion?', /Veretoote/],
    ['How do I transfer a patient to ICU?', /üleviimine/],
    ['How can I create an invoice?', /Arve koostamine/],
    ['How do I create a new role?', /Uue rolli/],
    ['How do I change thinking effort?', /arutlustase/],
  ]) {
    const { workflow, workflows } = ask(question);
    assert.equal(workflow, true, question);
    assert.match(workflows[0]?.heading || '', heading, question);
    assert.ok(workflows.length <= 4);
    assert.ok(workflows.every(item => !('keywords' in item) && !('tasks' in item)));
  }
  assert.equal(ask('How do I add a new entry?').workflows[0].labels['Uus kanne'], 'New entry');
});

test('merge instructions distinguish a marked duplicate from identifying a temporary case and retain the topic', () => {
  for (const question of ['How do I merge patients?', 'Walk me through merging two records', 'Kuidas kaks patsienti kokku liita?', 'Kuidas ühendada topeltkirjeid?',
    'How do I mark this patient as a duplicate?', 'What do I do with two charts for the same person?']) {
    const help = ask(question);
    assert.equal(help.workflow, true, question);
    const article = help.workflows[0];
    assert.match(article.heading, /topeltkirjete/);
    assert.match(article.steps, /Topeltkirje aktiivne visiit/);
    assert.equal(article.labels['Ühenda kirjega {name}'], 'Merge into {name}');
    assert.equal(article.labels['Topelt kirjest'], 'Duplicate of');
    assert.equal(article.labels['Võimalikud topeltkirjed'], 'Possible duplicates');
  }
  const temporary = ask('How do I merge a temporary patient with an existing record?').workflows[0];
  assert.match(temporary.steps, /Säiliva isiku aktiivne/);
  assert.equal(temporary.labels['Lisa ravijuht'], 'Add case');
  assert.match(ask('How can I identify an unknown patient?').workflows[0].heading, /Tundmatu patsiendi/);
  assert.match(ask('How do I get to the dialysis screen?').workflows[0].heading, /dialüüs/i);
  assert.match(ask('How do I register an unknown patient?').workflows[0].heading, /registreerimine/);
  assert.equal(ask('Does this patient have duplicate medications?').workflow, false);
  assert.match(ask('How do I move a booking?').workflows[0].steps, /kalendr/i);
  const history = ['How do I merge duplicate patients?', 'Who can do it?'].map(question => ({ question }));
  const followUp = chatGuide({ role: 'nurse' }, 'en', 'What if it has an active visit?', history, 'chart', () => ({}));
  assert.match(followUp.workflows[0].heading, /topeltkirjete/);
  assert.match(ask('What if it has an active visit?', 'How do I merge a temporary patient with an existing record?').workflows[0].heading, /Tundmatu patsiendi/);
  assert.equal(ask('What changed in the lab results?', history[0].question).workflow, false);
});

test('sharing a caseload covers team membership, patient assignment and time limits across turns', () => {
  const history = [];
  for (const question of [
    'Soovin anda ligipääsu oma patsientidele ka residendile. Kuidas seda teha?',
    'Kõigile patsientidele, kuna resident ei näe kõiki osakondi',
    'Aga kas ma saan seda teha kaheks nädalaks?',
  ]) {
    const help = chatGuide({ role: 'doctor' }, 'et', question, history, 'patients', () => ({}));
    assert.ok(help.workflow, question);
    const [team, temporary] = help.workflows;
    for (const step of ['Ravimeeskonnad', 'Liikmed', 'Salvesta meeskond', 'Muuda ravimeeskonda', 'Salvesta ravimeeskond', 'Minu patsiendid', 'Liikmesus ei aegu'])
      assert.ok(team.steps.includes(step), step);
    assert.match(temporary.steps, /168 tundi/);
    assert.equal(help.ui.careAccess.canManageTeams, true);
    assert.equal(help.ui.careAccess.canGrantTemporaryAccess, true);
    history.push({ question });
  }
  for (const question of [
    'How do I give a resident access to all my patients across wards for two weeks?',
    'Kas ravimeeskonna liikmele saab määrata lõppaja?',
    'Kuidas määran patsiendi teisele ravimeeskonnale?',
    'How do I add a patient to a care team without changing the team’s members?',
  ]) {
    const help = ask(question, '', 'nurse');
    assert.match(help.workflows[0].heading, /Ravimeeskonnad/, question);
    assert.deepEqual(help.ui.careAccess.teamEditor, ['Patient list', 'Care teams', 'Edit', 'Members', 'Save team']);
    assert.equal(help.ui.careAccess.canGrantTemporaryAccess, false);
  }
  const single = ask('How can I give temporary access to one chart without adding someone to a care team?', '', 'resident');
  assert.match(single.workflows[0].heading, /ajutine ligipääs/);
  assert.equal(single.ui.careAccess.canManageTeams, false);
  for (const question of ['Only one patient for a day', 'Ainult ühele patsiendile homme']) {
    assert.match(ask(question, history[0].question).workflows[0].heading, /ajutine ligipääs/);
  }
  assert.match(ask('Kas see aegub?', history[0].question).workflows[0].steps, /Liikmesus ei aegu/);
  assert.equal(ask('Kas see viitab sepsisele?', history[0].question).workflow, false);
  assert.equal(ask('Who is on the care team?', history[0].question).workflow, false);
});

test('complex questions find the relevant workflow before incidental matches', () => {
  for (const [question, heading, role] of [
    ['Kuidas näeb resident minu patsiente?', /Ravimeeskonnad/],
    ['Kuidas anda residendile ligipääs ühele patsiendile?', /ajutine ligipääs/],
    ['Kuidas anda patsiente üle öövalvesse?', /arstliku valve üleandmine/],
    ['Kas resident saab ise kande allkirjastada?', /Uus kanne/],
    ['How can I cancel a booking?', /Ambulatoorse aja broneerimine/],
    ['How can I reschedule an urgent CT scan without a slot?', /Röntgeni,/],
    ['How do I give a patient access to their own records?', /Portaali sisselogimine/],
    ['Kuidas muuta patsiendi voodikohta?', /Voodikoha vahetamine/],
    ['Kuidas saada patsiendi haigusloost PDF?', /Haigusloo väljavõte/],
    ['Can I move a note to another chart?', /Vale patsiendi kanne/],
    ['Patsient on juba välja kirjutatud, aga histoloogia vastus on veel tulemata. Kuidas määran vastutaja ja kuidas ta vastuse kätte saab?', /Vastutaja määramine/],
    ['The patient is going home with biopsy results still pending. Who gets notified and where do I assign responsibility?', /Vastutaja määramine/],
    ['Ma tegin kande vale patsiendi haiguslukku. Kuidas saan selle õige patsiendi juurde tõsta?', /Vale patsiendi kanne/],
    ['I signed a note on the wrong chart. How do I move it and preserve the audit trail?', /Vale patsiendi kanne/],
    ['How do I arrange a telephone follow-up without a time and blood tests before it?', /Telefonikontakt/],
    ['Soovin määrata homseks korduvad analüüsid ja jälgida vastuseid. Kuidas seda teha?', /Korduvad analüüsid/],
    ['How can I move an outpatient visit to an inpatient stay without losing the same case?', /Ambulatoorse visiidi või/],
    ['Kuidas muuta ambulatoorne visiit haiglaraviks samas ravijuhus?', /Ambulatoorse visiidi või/],
    ['How do I hand over my patients to the night doctor and when does their access end?', /arstliku valve üleandmine/],
    ['An imaging order is urgent but there are no free slots. How do I book it?', /Röntgeni,/],
    ['How do I change a patient’s bed without starting a new hospital stay?', /Voodikoha vahetamine/],
    ['Kuidas patsient sama haiglaravi jooksul teise voodisse üle viia?', /Voodikoha vahetamine/],
    ['How do I correct a signed discharge summary and send it again?', /Allkirjastatud epikriisi/],
    ['Kuidas parandan allkirjastatud epikriisi ja saadan selle uuesti?', /Allkirjastatud epikriisi/],
    ['How do I mark a sample as haemolysed and request a redraw?', /Hemolüüs/],
    ['Mu patsient vajab taastusravi. Kuidas küsida logopeedi konsultatsiooni õena?', /Konsultatsiooni tellimine/, 'nurse'],
    ['How do I configure a form that only shows some fields conditionally and test it before publishing?', /Uus struktureeritud vorm/],
    ['How do I undo a discharge recorded in error?', /Vale hospitaliseerimine/],
    ['How do I prescribe this medicine?', /Ravimi määramine/],
    ['How can a nurse record a patient\'s departure after the doctor has signed the discharge summary?', /Tegelik väljakirjutamine/, 'nurse'],
    ['I can\'t find a free slot for a colonoscopy. How do I put the patient on the waiting list?', /endoskoopia/],
    ['How do I register a patient who has no Estonian ID code but has a foreign passport?', /Uue patsiendi/],
    ['I need to cancel a lab order that has already been collected. Is that possible?', /Analüüsitellimuse tühistamine/],
    ['How do I declare a ward outbreak and isolate roommates after a positive influenza test?', /Gripp/],
    ['Patsiendil on vaja dialüüsi kolm korda nädalas. Kuidas saan teha korduvbroneeringu?', /Korduva dialüüsi/],
    ['How do I set up recurring dialysis appointments twice a week?', /Korduva dialüüsi/],
    ['How do I transfer a patient to a different hospital and keep the case linked?', /Teine haigla/],
    ['How do I export this encounter for a patient and record who received it?', /Haigusloo väljavõte/],
    ['How do I limit access to a sensitive psychiatric note so only a specific colleague can read it?', /Psühhiaatriline/],
    ['Can a resident sign a note independently? If not, who signs it?', /Uus kanne/],
    ['How do I create a lab order for an outpatient without an open visit?', /Vastuvõtueelne/],
    ['I need to give a colleague access to a patient\'s chart until the end of tomorrow. What do I click?', /ajutine ligipääs/],
  ]) {
    const help = ask(question, '', role);
    assert.ok(help.workflow, question);
    assert.match(help.workflows[0]?.heading || '', heading, question);
  }
});

test('shortcuts and prefilled drafts are restricted to the workspace, rights and validated fields', () => {
  const doctor = { role: 'doctor', admin: true };
  const open = (user, value, options, extra = []) => chatProposal(chatActions(user, options),
    { action: 'open', values: [{ field: 'target', value }, ...extra] });
  assert.ok(open(doctor, 'admin:duplicates', { attached: false }));
  assert.ok(open(doctor, 'page:patients', { attached: false }));
  for (const target of ['care-teams', 'new-team', 'temporary-access', 'care-assignment']) {
    assert.ok(open(doctor, target));
    assert.equal(open({ ...doctor, permissions: [] }, target), null);
    assert.equal(open(doctor, target, {}, [{ field: 'memberIds', value: 'someone' }]), null);
    assert.equal(Boolean(open(doctor, target, { attached: false })), ['care-teams', 'new-team'].includes(target));
  }
  assert.equal(open({ role: 'resident' }, 'new-team'), null);
  assert.equal(open({ role: 'nurse' }, 'temporary-access'), null);
  assert.ok(open(doctor, 'tab:specialties'));
  assert.ok(open(doctor, 'specialty:dialysis'));
  assert.equal(open({ role: 'physiotherapist' }, 'specialty:psychiatry'), null);
  assert.ok(open(doctor, 'score:childpugh', { scores: {} }));
  assert.equal(open(doctor, 'score:childpugh', { scores: { disabled: ['childpugh'] } }), null);
  assert.equal(open(doctor, 'tab:specialties', { attached: false }), null);
  assert.equal(open(doctor, 'duplicate', {}, [{ field: 'targetId', value: 'DEMO-2048' }]), null);
  assert.equal(open({ role: 'nurse' }, 'admin:duplicates'), null);
  const adminGuide = chatGuide(doctor, 'en', 'What can I do here?', [], 'admin duplicates', () => ({}));
  assert.equal(adminGuide.ui.workspace.currentPage, 'Possible duplicates');
  assert.ok(adminGuide.ui.workspace.administrationTabs.includes('Possible duplicates'));
  assert.deepEqual(ask('What can I do here?', '', 'nurse').ui.workspace.administrationTabs, []);
  assert.equal(open({ role: 'doctor', permissions: [] }, 'duplicate'), null);
  assert.equal(open({ role: 'radiologist' }, 'tab:nursing-care'), null);
  assert.equal(open({ role: 'laboratory' }, 'labs', { workspace: 'laboratory' }), null);
  assert.ok(open({ role: 'laboratory' }, 'page:worklist', { workspace: 'laboratory' }));
  const propose = (user, action, fields) => chatProposal(chatActions(user, { orderConfig: defaultOrderConfig, hospitalId: 'central' }),
    { action, values: Object.entries(fields).map(([field, value]) => ({ field, value })) });
  assert.ok(propose(doctor, 'order-imaging', { study: 'imaging-xr', 'img-region': 'chest' }));
  assert.equal(propose(doctor, 'order-imaging', { study: 'unknown' }), null);
  assert.equal(propose({ role: 'nurse' }, 'order-imaging', { study: 'imaging-xr' }), null);
  assert.equal(propose({ role: 'nurse' }, 'refer', { 'referral-target': 'specialty:cardiology' }), null);
  assert.ok(propose({ role: 'nurse' }, 'refer', { 'referral-target': 'specialty:speech-therapy' }));
  assert.equal(propose(doctor, 'task', { 'pc-task-label': 'x'.repeat(121) }), null);
  assert.deepEqual(propose(doctor, 'task', { 'pc-task-label': 'Follow up', 'pc-task-patient': 'x', 'pc-task-time': 'soon' }).values,
    [{ field: 'pc-task-label', value: 'Follow up' }]);
});

test('imaging instructions distinguish the study, region and prescribing right from lab access', () => {
  for (const question of ['Näita, kust tellida kopsupilti', 'Kuidas tellin rindkere röntgenit?', 'Kus tellida rindkere RTG?',
    'How do I order a chest X-ray?', 'Show me where to order a CXR', 'Where do I order an X-ray of the chest?']) {
    const { workflows, ui } = ask(question, 'Show lab results', 'resident');
    assert.equal(ui.canOrderImaging, true);
    assert.equal(workflows[0]?.heading, 'Kopsuröntgeni tellimine', question);
    assert.equal(workflows[0].labels['Uus radioloogiatellimus'], 'New imaging order');
    assert.equal(workflows[0].labels.Röntgenülesvõte, 'Radiograph');
    assert.equal(workflows[0].labels.Rindkere, 'Chest');
  }
  const nurse = ask('Kus tellida kopsuröntgenit?', '', 'nurse', 'et');
  assert.equal(nurse.ui.canOrderLabs, true);
  assert.equal(nurse.ui.canOrderImaging, false);
  assert.match(nurse.workflows[0].steps, /määramisõigust/);
  assert.match(ask('How do I order a hip X-ray?').workflows[0].heading, /^Röntgeni,/);
  assert.match(ask('Kust tellin rindkere KT?').workflows[0].heading, /KT tellimine/);
  for (const text of ['Näita laboritulemusi', 'Näita kopsuröntgeni vastust', 'Should I order a chest X-ray?', 'Telli kopsuröntgen']) {
    assert.equal(ask(text).workflow, false, text);
  }
});

test('ordering help uses the configured local choices, without sending the catalogue or preparation text', () => {
  const service = { ...defaultOrderConfig.services[0], id: 'demo-test', label: 'Taara spirometry', instructions: 'Private setup text' };
  const config = { ...defaultOrderConfig, services: [service] };
  const lookup = (question, permissions) => chatGuide({ role: 'doctor', permissions }, 'en', question, [], 'lab all admission', () => ({}), () => config).ui.orderSearch;
  const result = lookup('How do I order Taara spirometry?');
  assert.deepEqual(result.cataloguePath, ['Chart', 'New order', 'Search the order catalogue']);
  assert.equal(result.matches[0].name, service.label);
  assert.equal(result.matches[0].type, 'service');
  assert.ok(result.matches[0].fields.some(field => field.name === 'Mobility and transport needs'));
  assert.doesNotMatch(JSON.stringify(result), /Private setup text|demo-test/);
  assert.equal(lookup('How do I order a chest X-ray?', ['orderLab']), undefined);
  assert.equal(lookup('Should I order a chest X-ray?'), undefined);
  assert.equal(lookup('How do I order a hip X-ray?').matches[0].name, 'Hip radiograph');
  assert.equal(lookup('How do I order a CRP?').matches[0].type, 'laboratory');
});

test('death documentation includes handoff, distinguishes encounter paths and respects role and follow-up', () => {
  for (const question of ['What should I do when a patient dies?', 'Patsient suri. Mis edasi?', 'Kuidas märkida patsient surnuks?']) {
    const { workflow, workflows, ui } = ask(question, '', 'nurse', 'et');
    assert.ok(workflow);
    assert.equal(ui.canAdmitAndRecordDeath, false);
    assert.match(workflows[0].heading, /Surma registreerimine/);
    for (const step of ['Kirjuta välja', 'Lõpeta visiit', 'EMO lahkumine', 'Surma põhjuse tõend'])
      assert.ok(workflows[0].steps.includes(step));
    assert.ok(workflows.some(item => item.steps.includes('Sulge haiguslugu')));
    assert.equal(workflows[0].labels, undefined);
  }
  const followUp = ask('Aga lahangusaatekiri?', 'Patsient suri, mis edasi?');
  assert.match(followUp.workflows[0].steps, /Allkirjasta ja saada/);
  assert.equal(followUp.ui.canAdmitAndRecordDeath, true);
});

test('clinical questions and requests to act keep the ordinary chart and action path', () => {
  for (const question of ['How did the patient die?', 'Millesse suri patsient?', 'How do I treat delirium?',
    'How do I interpret the rising creatinine?', 'Which blood tests should I order next?', 'How do I tell if a patient has sepsis?', 'Does this patient need isolation?',
    'How do I interpret the latest lab results?', 'Telli transport', 'Open a new patient']) {
    const result = ask(question, 'How do I order labs?');
    assert.equal(result.workflow, false, question);
    assert.deepEqual(result.workflows, []);
  }
});

test('workspace help follows the role, selected workspace, overridden rights and chart tabs', () => {
  const doctor = { role: 'doctor', baseRoles: ['doctor'], permissions: ['orderLab'],
    documentAccess: { admission: 'none' }, fieldAccess: { allergies: 'read' } };
  const help = chatGuide(doctor, 'en', 'Why can’t I order an X-ray?', [], 'imaging', () => ({}));
  assert.equal(help.workflow, true);
  const info = help.ui.workspace;
  assert.equal(info.currentPage, 'Imaging');
  assert.deepEqual(info.conditionalPageActions, []);
  assert.equal(info.rights['Prescribe medicines and order imaging'], false);
  assert.equal(info.fieldAccess.Allergies, 'read');
  assert.equal(info.documentAccess['Admission note'], 'none');
  assert.ok(!info.assistantOnChart.includes('Review prescription'));
  const lab = chatGuide({ role: 'laboratory' }, 'en', 'What can I do here?', [], 'worklist', () => ({}), null, null, 'laboratory');
  assert.deepEqual(lab.ui.workspace.sidebar, ['Lab tests']);
  assert.deepEqual(lab.ui.workspace.chartTabs, []);
  assert.deepEqual(lab.ui.workspace.assistantOnChart, []);
  assert.deepEqual(lab.ui.forms, []);
  const et = chatGuide({ role: 'doctor' }, 'et', 'Mida ma siin teha saan?', [], 'lab all admission', () => ({}));
  assert.equal(et.ui.workspace.currentPage, 'Analüüsid');
  assert.deepEqual(et.ui.workspace.conditionalPageActions, ['Uus analüüsitellimus']);
  assert.equal(ask('Why is the patient short of breath?').ui.workspace, undefined);
});

test('chat guide tells nurses they can send allied ward consultations only', () => {
  const nurse = chatGuide({ role: 'nurse', baseRoles: ['nurse'], roles: ['nurse'] }, 'en', 'How do I refer to speech therapy?', [], 'chart', () => ({}));
  assert.equal(nurse.ui.canSendReferral, true);
  assert.equal(nurse.ui.referralTargets.length, 7);
  assert.ok(nurse.ui.referralTargets.every(item => item.endsWith('Ward consultation')));
  const doctor = chatGuide({ role: 'doctor' }, 'en', 'How do I refer?', [], 'chart', () => ({}));
  assert.equal(doctor.ui.canSendReferral, true);
  assert.equal(doctor.ui.referralTargets, undefined);
  const student = chatGuide({ role: 'nurse', supervised: true }, 'en', 'How do I refer?', [], 'chart', () => ({}));
  assert.equal(student.ui.canSendReferral, false);
});

test('forms expose approved definitions only and distinguish published, note and specialty paths', () => {
  const published = () => [{ form: 'Demo mobility', label: 'Walking distance', type: 'Number', required: 'Yes',
    shownWhen: 'Adults (18+)', default: 'Hidden default', value: 'Hidden value', history: ['Hidden history'] }];
  const form = chatGuide({ role: 'nurse' }, 'en', 'Which fields are required for Demo mobility?', [], 'chart', () => ({}), null, published);
  const definition = form.ui.forms.find(item => item.name === 'Demo mobility');
  assert.equal(definition.requiresSelectedEncounter, true);
  assert.deepEqual(definition.fields, [{ name: 'Walking distance', type: 'Number', required: true, condition: 'Adults (18+)' }]);
  assert.doesNotMatch(JSON.stringify(form), /Hidden/);
  const note = ask('Which fields are required for an admission note?').ui.forms[0];
  assert.deepEqual(note.path, ['Documentation', 'New entry', 'Document type', 'Admission note']);
  assert.ok(note.sections.includes('Reason for admission'));
  const nutrition = ask('Kuidas täita toitmisraviplaan?', '', 'doctor', 'et').ui.forms[0];
  assert.equal(nutrition.path[0], 'Erialakirjed');
  assert.ok(nutrition.fields.some(field => field.required));
  assert.ok(!ask('How do I complete a nutrition therapy plan?', '', 'physiotherapist').ui.forms
    .some(item => item.name === 'Nutrition therapy plan'));
  const config = workflowSettings({ changeReason: 'required', timelineDirection: 'Other secret',
    referralHoursRoutine: 40, criticalResultMinutes: 9999, criticalResultDoctor: 'Hidden name', aiProvider: 'Hidden provider' }, 'en');
  assert.deepEqual(config, { 'Reason for changing saved data': 'Required', 'Routine referrals due within (hours)': 40 });
});

test('only bounded numeric handbook topics can be selected for additional instructions', () => {
  for (const invalid of [[], [-1], [0], [1.5], [1, 2, 3, 4], ['1'], [handbookTopics.length + 1], ['file'], { id: 1 }])
    assert.deepEqual(selectedProcedures(invalid, 'en'), []);
  const selected = selectedProcedures([1, 1, 2], 'en');
  assert.equal(selected.length, 2);
  assert.deepEqual(Object.keys(selected[0]).sort(), ['heading', 'labels', 'steps']);
});
