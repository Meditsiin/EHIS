// Code 128 (code set B) barcodes as SVG, and reading what a scanner types: shared by the browser and the tests.
// Each symbol is six alternating bar/space widths in modules (bar first); the stop symbol has seven.
export const code128Patterns = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
const startB = 104, stop = 106;

// Symbol values of a code set B barcode: start, data, mod-103 check symbol, stop.
export function code128Values(text) {
  const value = String(text ?? '');
  if (!value || value.length > 60 || /[^\x20-\x7e]/.test(value)) throw new Error('A barcode holds 1 to 60 printable ASCII characters.');
  const data = [...value].map(character => character.charCodeAt(0) - 32);
  const check = data.reduce((sum, symbol, index) => sum + symbol * (index + 1), startB) % 103;
  return [startB, ...data, check, stop];
}
// Bar and space widths, bar first, with no quiet zone.
export const code128Widths = text => code128Values(text).flatMap(symbol => [...code128Patterns[symbol]].map(Number));

// An SVG of the barcode with a 10-module quiet zone on each side and, by default, the text below it.
export function barcodeSvg(text, { height = 48, module = 2, label = true } = {}) {
  const widths = code128Widths(text), quiet = 10 * module;
  let x = quiet;
  const bars = widths.map((width, index) => {
    const bar = index % 2 === 0 ? `<rect x="${x}" y="0" width="${width * module}" height="${height}"/>` : '';
    x += width * module;
    return bar;
  }).join('');
  const total = x + quiet, textHeight = label ? 14 : 0;
  const safe = String(text).replace(/[&<>"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]);
  return `<svg class="barcode" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${height + textHeight}" width="${total}" height="${height + textHeight}" role="img" aria-label="${safe}" data-barcode="${safe}"><rect width="${total}" height="${height + textHeight}" fill="#fff"/><g fill="#000">${bars}</g>${label ? `<text x="${total / 2}" y="${height + 12}" font-family="monospace" font-size="12" text-anchor="middle">${safe}</text>` : ''}</svg>`;
}

// What a keyboard-wedge scanner typed, from a Code 128 label, a QR code or an RFID reader:
// a plain identifier, a URL (GS1 Digital Link style, the identifier in ?id= or the last path segment),
// a "ehis:<kind>/<id>" payload, or a GS1 element string whose AI 21 (serial) carries the identifier.
export function readScan(input) {
  let text = String(input ?? '').replace(/[\r\n]+$/, '').trim();
  if (!text || text.length > 300) return null;
  const uri = text.match(/^ehis:(?:\w+\/)?([\w.-]{1,60})$/i);
  if (uri) return uri[1];
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      text = url.searchParams.get('id') || decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) || '');
    } catch { return null; }
  }
  // GS1: FNC1 / group separator (\x1d) or bracketed AIs; AI 21 is the serial.
  const serial = text.match(/(?:\(21\)|\x1d21|^21)([\w.-]{1,40})/);
  if (/[\x1d]|^\(\d{2}\)/.test(text) && serial) return serial[1];
  return /^[\w.-]{1,60}$/.test(text) ? text : null;
}
