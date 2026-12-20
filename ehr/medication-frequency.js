// Keep the formulary key for scheduling and editing. A prescriber's explicit PRN interval
// takes precedence over that preset everywhere an instruction is shown or exported.
import { translate, recordText, getLanguage } from './i18n.js';
import { prnIntervalHours, formatMg } from './model.js';

export function medicationFrequency(item, language = getLanguage()) {
  const hours = prnIntervalHours(item);
  if (!hours) return recordText(item.frequency, language);
  const number = value => language === 'et' ? String(value).replace('.', ',') : String(value);
  const parts = [translate(language, 'As needed, at least {hours} h apart', { hours: number(hours) })];
  if (item.maximumDailyMg) parts.push(translate(language, 'up to {dose} in 24 h', { dose: number(formatMg(item.maximumDailyMg)) }));
  if (item.maximumDoses) parts.push(translate(language, 'at most {count} doses in 24 h', { count: item.maximumDoses }));
  return parts.join(' · ');
}
