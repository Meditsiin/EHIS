// A deliberately small Markdown dialect for clinical narratives. No HTML, links or images are interpreted.
export const encodeRichText = value => String(value ?? '').replace(/\r\n?/g, '\n');
const escape = value => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

// Match emphasis with a stack, so long or unfinished input needs no recursive/backtracking parser.
function inline(source, html) {
  const pieces = [], stack = [];
  let start = 0, index = 0;
  const text = value => { if (value) pieces.push({ text: value }); };
  while (index < source.length) {
    if (source[index] === '\\' && /[\\*#.+-]/.test(source[index + 1] || '')) {
      text(source.slice(start, index)); text(source[index + 1]); index += 2; start = index; continue;
    }
    if (source[index] !== '*') { index++; continue; }
    text(source.slice(start, index));
    const from = index;
    while (source[index] === '*') index++;
    let remaining = index - from;
    const mayOpen = index < source.length && !/\s/.test(source[index]);
    const mayClose = from > 0 && !/\s/.test(source[from - 1]);
    while (remaining) {
      const top = stack.at(-1);
      if (mayClose && top && top.size <= remaining) {
        top.matched = true; stack.pop();
        pieces.push({ size: top.size, matched: true, closing: true }); remaining -= top.size;
      } else if (mayOpen) {
        const opening = { size: remaining >= 2 ? 2 : 1, matched: false };
        pieces.push(opening); stack.push(opening); remaining -= opening.size;
      } else { text('*'.repeat(remaining)); remaining = 0; }
    }
    start = index;
  }
  text(source.slice(start));
  return pieces.map(piece => piece.text !== undefined ? html ? escape(piece.text).replace(/\n/g, '<br>') : piece.text
    : !piece.matched ? '*'.repeat(piece.size) : !html ? '' : `<${piece.closing ? '/' : ''}${piece.size === 2 ? 'strong' : 'em'}>`).join('');
}

function blocks(value) {
  const result = [];
  let paragraph = [], list = null;
  const flush = () => { if (paragraph.length) result.push({ type: 'p', text: paragraph.join('\n') }); paragraph = []; list = null; };
  for (const line of encodeRichText(value).split('\n')) {
    if (!line.trim()) { flush(); continue; }
    const heading = /^(#{1,6})[ \t]+(.+)$/.exec(line);
    if (heading) { flush(); result.push({ type: `h${heading[1].length}`, text: heading[2] }); continue; }
    const item = /^([-*+]|[1-9]\d{0,8}\.)[ \t]+(.*)$/.exec(line);
    if (item) {
      if (paragraph.length) flush();
      const type = /^[-*+]$/.test(item[1]) ? 'ul' : 'ol';
      if (!list || list.type !== type) { list = { type, items: [] }; result.push(list); }
      list.items.push(item[2]); continue;
    }
    list = null; paragraph.push(line);
  }
  flush();
  return result;
}

export const renderRichText = value => blocks(value).map(block => block.items
  ? `<${block.type}>${block.items.map(item => `<li>${inline(item, true)}</li>`).join('')}</${block.type}>`
  : `<${block.type}>${inline(block.text, true)}</${block.type}>`).join('');
export const renderRichSource = renderRichText;
export const plainText = value => blocks(value).map(block => block.items
  ? block.items.map(item => inline(item, false)).join('\n') : inline(block.text, false)).join('\n\n');
// Word-level difference of two texts (longest common subsequence after trimming the shared start and end).
export function wordDiff(before, after) {
  const a = String(before ?? '').split(/(\s+)/).filter(Boolean), b = String(after ?? '').split(/(\s+)/).filter(Boolean);
  let start = 0, end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(start, a.length - end), y = b.slice(start, b.length - end);
  // Bound memory for long, unrelated narratives. Beyond 4M cells (~8 MiB),
  // retain matching ends and show the middle as a single replacement.
  if (x.length * y.length > 4_000_000) {
    return [
      { type: 'same', text: a.slice(0, start).join('') },
      { type: 'removed', text: x.join('') },
      { type: 'added', text: y.join('') },
      { type: 'same', text: a.slice(a.length - end).join('') },
    ].filter(part => part.text);
  }
  const table = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) table[i][j] = x[i] === y[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const parts = [], push = (type, text) => { if (parts.at(-1)?.type === type) parts.at(-1).text += text; else parts.push({ type, text }); };
  if (start) push('same', a.slice(0, start).join(''));
  let i = 0, j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { push('same', x[i]); i++; j++; }
    else if (j < y.length && (i === x.length || table[i][j + 1] >= table[i + 1][j])) push('added', y[j++]);
    else push('removed', x[i++]);
  }
  if (end) push('same', a.slice(a.length - end).join(''));
  return parts;
}
