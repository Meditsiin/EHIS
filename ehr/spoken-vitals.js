// Observations read from dictated or typed text, in English or Estonian: "BP 128 over 76, pulse 88, sats 95 on air, temp 37.2".
// A value counts only after its name (or as a blood pressure with a slash), so a stray number is never guessed into a field.
// shortcut: values must be digits, as speech models write them; add number words if a model spells them out.
const value = '(\\d{1,3}(?:\\.\\d{1,2})?)(?!\\d)';
const gap = '[\\s:=,.-]*(?:(?:is|was|of|at|about|on|oli|umbes)[\\s:=,.-]+)?';
const name = names => `(?<!\\p{L})(?:${names})(?!\\p{L})`;
const rule = names => new RegExp(name(names) + gap + value, 'gu');

// Consciousness comes first so "responds to pain" is not read as a pain score.
const levels = [
  ['U', 'unresponsive|not responding|ei reageeri|teadvuseta'],
  ['P', 'responds? to pain|reageerib valule|valule'],
  ['V', 'responds? to voice|reageerib häälele|häälele'],
  ['C', 'new confusion|newly confused|confused|segasus\\p{L}*|segane|segaduses'],
  ['A', 'alert|ärkvel|kontaktne|teadvusel'],
];
const signs = [
  ['spo2', rule('spo2|o2 sat\\p{L}*|oxygen saturation|hapnikusaturatsioon\\p{L}*|sat\\p{L}*')],
  ['heartRate', rule('heart rate|pulse rate|puls\\p{L}*|hr|fr|ssk|südame\\s?löögisagedus\\p{L}*|südamesagedus\\p{L}*|löögisagedus\\p{L}*')],
  ['respiratoryRate', rule('respiratory rate|resp\\p{L}*(?: rate)?|breathing rate|rr|hingamissagedus\\p{L}*|hingamine|hingab|hs')],
  ['temperature', rule('temp\\p{L}*|kehatemp\\p{L}*')],
  ['pain', rule('pain score|pain|nrs|valu\\p{L}*')],
  ['capillaryGlucose', rule('blood sugar|glucose|sugar|cbg|bm|glükoos\\p{L}*|veresuhkur\\p{L}*|suhkur\\p{L}*')],
];
const devices = [
  ['HFNC', 'high.?flow|hfnc|optiflow|kõrgvoolu\\p{L}*'],
  ['NRB', 'non.?rebreather|reservoir mask|reservuaari\\p{L}*'],
  ['VM', 'venturi\\p{L}*'],
  ['NC', 'nasal cannula|nasal prongs|nasal|nina\\p{L}*'],
  ['FM', 'face mask|simple mask|mask\\p{L}*'],
];

export function parseSpokenVitals(input) {
  const found = {};
  let text = ` ${String(input || '').toLowerCase()} `
    .replace(/sp\s?o\s?(?:2|₂|two)/g, 'spo2')
    .replace(/(\d)\s*(?:point|koma|comma)\s*(\d)/g, '$1.$2').replace(/(\d),(\d)/g, '$1.$2');
  // Each rule blanks what it read, so a number is used once.
  const take = (pattern, read) => { text = text.replace(pattern, (...match) => { read(match); return ' '; }); };
  for (const [level, names] of levels) take(new RegExp(name(names), 'gu'), () => { found.consciousness ??= level; });
  const pressure = ([, systolic, diastolic]) => Object.assign(found, { systolic: Number(systolic), diastolic: Number(diastolic) });
  take(new RegExp(name('blood pressure|pressure|bp|vererõhk\\p{L}*|rõhk\\p{L}*|rr|ar') + gap + '(\\d{2,3})\\s*(?:/|over|peal|ja|-)?\\s*(\\d{2,3})(?!\\d)', 'gu'), pressure);
  take(/(?<![\d.])(\d{2,3})\s*\/\s*(\d{2,3})(?![\d.])/g, pressure);
  for (const [key, pattern] of signs) take(pattern, ([, number]) => { found[key] = Number(number); });
  take(new RegExp(value + '\\s*(?:l/min|litres?|liters?|liitri\\p{L}*|l)(?!\\p{L})', 'gu'), ([, number]) => { found.oxygenFlow = Number(number); });
  for (const [device, names] of devices) take(new RegExp(name(names), 'gu'), () => { found.oxygenDevice ??= device; });
  // A flow or a device means oxygen; otherwise "on air" answers the NEWS2 air or oxygen question.
  take(new RegExp(name('room air|air|toaõh\\p{L}*|õhk|õhul'), 'gu'), () => { found.oxygen ??= 'air'; });
  take(new RegExp(name('oxygen|hapnik\\p{L}*|o2'), 'gu'), () => { found.oxygen = 'oxygen'; });
  if (found.oxygenFlow !== undefined || found.oxygenDevice) found.oxygen = 'oxygen';
  return found;
}
