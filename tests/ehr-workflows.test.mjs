import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { helpArticle } from '../ehr/ops.js';
import { readWorkflows, workflowManual } from '../server/ehr-workflows.mjs';
import { chatGuide } from '../server/ehr-chat-guide.mjs';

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
