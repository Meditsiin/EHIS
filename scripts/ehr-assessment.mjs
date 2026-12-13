// Index existing restricted records by reference. Never open reports or issue clinical approval.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function labels(file, heading, minimum) {
  const lines = readFileSync(new URL('../docs/' + file, import.meta.url), 'utf8').split(/\r?\n/);
  const start = lines.findIndex(line => line.startsWith('| ' + heading + ' |'));
  const names = [];
  for (let i = start + 2; lines[i]?.startsWith('| '); i++) names.push(lines[i].split('|')[1].trim());
  if (start < 0 || new Set(names).size !== names.length || names.length < minimum) throw new Error('Review the checklist in ' + file);
  return names;
}

const outcomes = labels('security.md', 'Area', 8);
const decisions = labels('external-assessment.md', 'Decision', 5);
const measures = ['isolationSeconds', 'recoverySeconds', 'recoveryPointAgeSeconds'];
const index = (keys, item) => Object.fromEntries(keys.map(key => [key, item()]));
const validRoster = roster => Array.isArray(roster) && roster.length && new Set(roster).size === roster.length &&
  roster.every(entry => typeof entry === 'string' && /^[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/.test(entry));
const sites = roster => [...new Set(roster.map(entry => entry.split(':')[0]))];

export function template(roster) {
  if (!validRoster(roster)) throw new Error('Provide unique site:role pairs.');
  return {
    release: '', configuration: '', scopeRef: '', roster,
    assessments: index(roster, () => ({
      outcomes: index(outcomes, () => ({ result: 'Pending', evidenceRef: '' })),
      measures: index(measures, () => ({ limit: null, observed: null })),
      recoveryExerciseRef: '', reconciliationRef: '',
    })),
    decisions: index(sites(roster), () => index(decisions, () => ({
      result: 'Pending', ownerRef: '', signedRef: '', signedOn: '', reviewBy: '',
    }))),
  };
}

const supplied = value => typeof value === 'string' && value.trim() && !/^(?:pending|unknown|n\/a|tbd|none|-)$/i.test(value.trim());
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function gaps(record, today = new Date().toISOString().slice(0, 10)) {
  if (!validRoster(record?.roster)) return ['Missing or invalid site and role list'];
  const missing = [];
  for (const key of ['release', 'configuration', 'scopeRef']) if (!supplied(record[key])) missing.push(key);
  // A deleted roster entry must not silently hide that site's outstanding decisions.
  const expectedSites = sites(record.roster);
  if (Object.keys(record.assessments ?? {}).some(pair => !record.roster.includes(pair))) missing.push('Assessment outside the supplied site and role list');
  if (Object.keys(record.decisions ?? {}).some(site => !expectedSites.includes(site))) missing.push('Decision outside the supplied site list');
  for (const pair of record.roster) {
    const assessment = record.assessments?.[pair];
    if (!assessment) { missing.push(pair + ' · missing assessment'); continue; }
    for (const area of outcomes) {
      const row = assessment.outcomes?.[area];
      if (row?.result !== 'Pass' || !supplied(row.evidenceRef)) missing.push(pair + ' · ' + area);
    }
    for (const measure of measures) {
      const row = assessment.measures?.[measure];
      if (!Number.isFinite(row?.limit) || !Number.isFinite(row?.observed) || row.observed < 0 || row.observed > row.limit)
        missing.push(pair + ' · missing or missed limit · ' + measure);
    }
    for (const key of ['recoveryExerciseRef', 'reconciliationRef']) if (!supplied(assessment[key])) missing.push(pair + ' · ' + key);
  }
  for (const site of expectedSites) {
    for (const name of decisions) {
      const row = record.decisions?.[site]?.[name];
      if (row?.result !== 'Approved' || !supplied(row.ownerRef) || !supplied(row.signedRef) ||
        !date(row.signedOn) || !date(row.reviewBy) || row.signedOn > today || row.reviewBy <= today)
        missing.push(site + ' · missing, pending or outdated decision · ' + name);
    }
  }
  return missing;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , command, ...args] = process.argv;
  if (command === 'template' && validRoster(args)) {
    console.log(JSON.stringify(template(args), null, 2));
  } else if (command === 'check' && args.length === 1) {
    try {
      const missing = gaps(JSON.parse(readFileSync(args[0], 'utf8').replace(/^\uFEFF/, '')));
      console.log(missing.length ? missing.join('\n') : 'All indexed fields are present and reported limits are met.');
      console.log('References only. No signatures verified. Clinical use remains blocked.');
      if (missing.length) process.exitCode = 1;
    } catch {
      console.error('Cannot read the local JSON evidence index. Check the file and UTF-8 encoding.');
      process.exitCode = 2;
    }
  } else {
    console.error('Usage: npm run --silent assessment -- template A:regional B:general | check <index.json>');
    process.exitCode = 2;
  }
}
