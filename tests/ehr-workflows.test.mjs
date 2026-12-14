import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { helpArticle } from '../ehr/ops.js';
import { readWorkflows, workflowManual } from '../server/ehr-workflows.mjs';
import { chatGuide, handbookTopics, selectedProcedures } from '../server/ehr-chat-guide.mjs';
import { workflowSettings } from '../server/ehr-chat-reference.mjs';
import { defaultOrderConfig } from '../ehr/orders.js';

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
  assert.deepEqual(result.cataloguePath, ['Chart', 'Summary', 'New order', 'Search the order catalogue']);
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
