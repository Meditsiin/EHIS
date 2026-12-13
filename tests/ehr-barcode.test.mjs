import test from 'node:test';
import assert from 'node:assert/strict';
import { code128Patterns, code128Values, code128Widths, barcodeSvg, readScan } from '../ehr/barcode.js';

// Independent decoder: SVG bars back to module widths, widths back to symbols, symbols back to text.
function decodeSvg(svg) {
  const bars = [...svg.matchAll(/<rect x="(\d+)" y="0" width="(\d+)"/g)].map(match => [Number(match[1]), Number(match[2])]);
  const module = 2, widths = [];
  bars.forEach(([x, width], index) => {
    if (index) widths.push((x - bars[index - 1][0] - bars[index - 1][1]) / module);
    widths.push(width / module);
  });
  const symbols = [];
  for (let index = 0; index < widths.length;) {
    const size = widths.length - index === 7 ? 7 : 6;
    symbols.push(code128Patterns.indexOf(widths.slice(index, index + size).join('')));
    index += size;
  }
  return symbols;
}

test('the Code 128 table is complete and every symbol is well formed', () => {
  assert.equal(code128Patterns.length, 107);
  assert.equal(new Set(code128Patterns).size, 107, 'Every symbol is unique');
  code128Patterns.forEach((pattern, value) => {
    const widths = [...pattern].map(Number);
    assert.equal(widths.reduce((sum, width) => sum + width, 0), value === 106 ? 13 : 11, `Symbol ${value} is 11 modules wide`);
    assert.equal(widths.filter((_, index) => index % 2 === 0).reduce((sum, width) => sum + width, 0) % 2, 0, `Symbol ${value} has an even bar sum`);
  });
});

test('code set B encodes the start symbol, data, mod-103 check symbol and stop', () => {
  // 104 + 33·1 + 34·2 + 35·3 = 310 ≡ 1 (mod 103)
  assert.deepEqual(code128Values('ABC'), [104, 33, 34, 35, 1, 106]);
  assert.deepEqual(code128Widths('A').slice(0, 6), [2, 1, 1, 2, 1, 4], 'Start B');
  assert.deepEqual(code128Widths('A').slice(-7), [2, 3, 3, 1, 1, 1, 2], 'Stop');
  for (const bad of ['', 'Õun', 'x'.repeat(61), null]) assert.throws(() => code128Values(bad));
});

test('the SVG bars decode back to the encoded text', () => {
  for (const text of ['DEMO-2048', 'ORD-0001', 'SRV-000012', 'REF-000001', 'RIS-000003']) {
    const symbols = decodeSvg(barcodeSvg(text));
    assert.deepEqual(symbols, code128Values(text), text);
    assert.equal(symbols.slice(1, -2).map(symbol => String.fromCharCode(symbol + 32)).join(''), text);
    const check = symbols.slice(1, -2).reduce((sum, symbol, index) => sum + symbol * (index + 1), 104) % 103;
    assert.equal(symbols.at(-2), check);
  }
  assert.match(barcodeSvg('A<B'), /aria-label="A&lt;B"/, 'Text is escaped');
});

test('scanned input from labels, QR codes and RFID tags reduces to an identifier', () => {
  assert.equal(readScan('DEMO-2048\r\n'), 'DEMO-2048');
  assert.equal(readScan('ehis:patient/DEMO-2048'), 'DEMO-2048');
  assert.equal(readScan('https://id.example.org/patient/DEMO-2051'), 'DEMO-2051');
  assert.equal(readScan('https://id.example.org/scan?id=ORD-0001'), 'ORD-0001');
  assert.equal(readScan('(01)05012345678900(21)SRV-000001'), 'SRV-000001');
  assert.equal(readScan('0105012345678900\x1d21SRV-000002'), 'SRV-000002');
  assert.equal(readScan('not a code!'), null);
  assert.equal(readScan(''), null);
});
