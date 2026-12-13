import { suggestIcd10, notePhrase } from './icd10.js';
import { orderCatalogue } from './orders.js';
import { tests, getDemoNow, tallinnDate } from './model.js';
import { recordText } from './i18n.js';

// Keyword matches are review aids: they never infer a diagnosis or place an order.
export function suggestOrders(text, config) {
  return orderCatalogue(config).flatMap(item => {
    if (!['laboratory', 'imaging'].includes(item.type)) return [];
    const aliases = item.id === 'lab:test:crp' ? ['CRP'] : item.type === 'laboratory' && item.open.testIds ? item.open.testIds.map(id => tests[id]?.shortLabel).filter(Boolean) : [];
    if (item.type === 'imaging' && /radiograph/i.test(item.label)) aliases.push('chest X-ray', 'chest radiograph', 'rindkere röntgen');
    const phrase = notePhrase(text, [item.label, recordText(item.label, 'et'), ...aliases]);
    return phrase ? [{ type: 'order', code: item.id, label: item.label, phrase }] : [];
  }).slice(0, 10);
}

export function noteSuggestions(record, noteId, catalogue, orderConfig, userId) {
  const note = record.notes.find(item => item.id === noteId);
  if (!note) return [];
  const feedback = (record.suggestionFeedback || []).filter(item => item.noteId === noteId && item.authorId === userId);
  return [...suggestIcd10(note.body, 10, catalogue, tallinnDate(getDemoNow())).map(item => ({ type: 'diagnosis', code: item.code, label: item.name, et: item.et, phrase: item.phrase })), ...suggestOrders(note.body, orderConfig)]
    .filter(item => feedback.findLast(entry => entry.type === item.type && entry.code === item.code)?.decision !== 'rejected');
}
