import { h, richText } from './views.js';
import { t } from './i18n.js';
import { wordDiff } from './rich-text.js';

export function noteRevisionDetails(entry, stamp) {
  const before = entry.before?.body, after = entry.after?.body;
  const reason = entry.changeReason || entry.after?.moveReason;
  const changed = typeof before === 'string' && typeof after === 'string' && before !== after;
  const beforeTime = entry.before?.eventTime || entry.before?.time, afterTime = entry.after?.eventTime || entry.after?.time;
  const timeChanges = beforeTime && afterTime && beforeTime !== afterTime ? `<dt>${h(t('Date and time'))} · ${h(t('Before'))}</dt><dd>${h(stamp(beforeTime))}</dd><dt>${h(t('Date and time'))} · ${h(t('After'))}</dt><dd>${h(stamp(afterTime))}</dd>` : '';
  return `<dl class="source-details note-revision-meta"><dt>${h(t('Author'))}</dt><dd>${h(entry.userName || entry.after?.author || '')}</dd><dt>${h(t('Recorded'))}</dt><dd>${h(stamp(entry.time))}</dd><dt>${h(t('Reason for change'))}</dt><dd>${h(reason || t('Not recorded'))}</dd>${timeChanges}</dl>${changed ? `<div class="note-diff" aria-label="${h(t('Changes from the previous version'))}">${wordDiff(before, after).map(part => part.type === 'same' ? h(part.text) : `<${part.type === 'added' ? 'ins' : 'del'}>${h(part.text)}</${part.type === 'added' ? 'ins' : 'del'}>`).join('')}</div>` : ''}<div class="note-revision-content">${typeof before === 'string' ? `<details><summary>${h(t('Before correction'))}</summary>${richText(before)}</details>` : ''}${typeof after === 'string' ? `<details ${changed ? 'open' : ''}><summary>${h(t('Saved version'))}${entry.after?.version ? ` · ${entry.after.version}` : ''}</summary>${richText(after)}</details>` : ''}</div>`;
}
