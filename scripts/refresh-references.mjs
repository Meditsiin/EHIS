// Reference data only. The Render startup step works offline.
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { readRegistryArchive, sourceCache, sourceFilename } from './catalogue-cache.mjs';
import { fullCatalogues, snapshot, validate, validateBase } from '../server/ehr-catalogues.mjs';
import releases from './tehik-releases.json' with { type: 'json' };

const directory = path.dirname(fileURLToPath(snapshot));
const baseFile = path.join(directory, 'ehis-catalogues-base.json');
const prepare = process.argv.includes('--render-build');
const finish = process.argv.indexOf('--render-start');
const atcUrl = 'https://www.ravimiregister.ee/?pv=PublicDownloads';
const packagesUrl = 'https://www.ravimiregister.ee/Data/XML/pakendid_detail_v2.csv';
if (prepare && finish !== -1) throw Error('Run --render-build and --render-start separately.');
// Render can keep the same commands when switching modes. An explicit local
// refresh still prepares a full snapshot before the user switches to full.
if ((prepare || finish !== -1) && !fullCatalogues()) {
  console.log('Sample mode skips the Render catalogue import.');
  process.exit(0);
}
const cache = sourceCache(path.join(process.env.XDG_CACHE_HOME || directory, 'ehis-reference-v1'),
  process.env.EHR_CATALOGUE_REVISION || '1', !prepare && !process.argv.includes('--cached'));
const baltic = new TextDecoder('windows-1257', { fatal: true });
let nextRequest = 0;
async function download(url, options) {
  // Downloads are sequential. Space even fast responses by at least one
  // second and stop on the first failure, including rate-limit responses.
  if (nextRequest > Date.now()) await delay(nextRequest - Date.now());
  nextRequest = Date.now() + 1000;
  const response = await fetch(url, { signal: AbortSignal.timeout(60000), ...options });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response;
}
const bytes = async (url, options) => Buffer.from(await (await download(url, options)).arrayBuffer());

// Compact rows [code, Estonian term, English term?, alternate names?, WHO foundation URI?].
function* concepts(nodes) {
  for (const { code, display, property = [], designation = [], concept = [] } of nodes) {
    const status = property.find(p => p.code === 'status')?.valueCode;
    if (!status || status === 'active') {
      const en = designation.find(d => d.language === 'en' && d.use?.code === 'display')?.value;
      const aliases = new Set([...designation.map(d => d.value), ...property.filter(p => p.code === 'synonym').map(p => p.valueString)]);
      const extra = [...aliases].filter(value => value && ![display, en, code].includes(value)).join(' · ');
      const uri = property.find(p => p.code === 'foundationURI')?.valueString;
      if (uri) yield [code, display, en || '', extra, uri];
      else yield extra ? [code, display, en || '', extra] : en ? [code, display, en] : [code, display];
    }
    yield* concepts(concept);
  }
}

async function tehik(group, id, work) {
  const [key, version] = id.split('--');
  const source = 'https://term.tehik.ee/fhir/CodeSystem/' + id;
  const resource = JSON.parse((await cache.get(source, () => bytes(source))).toString('utf8'));
  assert(resource.resourceType === 'CodeSystem' && resource.content === 'complete' && resource.status === 'active', id);
  assert(resource.id === id && resource.url === 'https://fhir.ee/CodeSystem/' + key && resource.version === version, id);
  if (key === 'tellitavad-protseduurid') await writeFile(path.join(work, id + '.json'), JSON.stringify(resource));
  return { key, group, title: resource.title, version, source, rows: [...concepts(resource.concept)] };
}

async function humanAtc(source) {
  const page = await (await download(source)).text();
  // Submit the public human ATC CSV download button with the form's hidden fields.
  const body = new URLSearchParams();
  for (const [, name, value] of page.matchAll(/<input type="hidden" name="([^"]+)"[^>]*?value="([^"]*)"/g)) body.set(name, value);
  body.set('__EVENTTARGET', page.match(/__doPostBack\('([^']+\$humAtcDownload)'/)[1]);
  body.set('__EVENTARGUMENT', '');
  return bytes(source, { method: 'POST', body });
}

function medicines(input) {
  const csv = baltic.decode(input);
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  assert.equal(header, 'ATC kood;Nimi;');
  const rows = lines.map(line => {
    const [, code, name] = line.match(/^([A-Z0-9]+);([^;]+);$/);
    return [code, name];
  });
  return { key: 'atc', group: 'Medicines', title: 'ATC · Ravimiregister', source: atcUrl, rows };
}

async function laboratory() {
  // ELHR exports tab-separated Baltic text. Some method fields contain tabs,
  // so read the common and short names relative to the end of the row.
  const source = 'https://elhr.digilugu.ee/data/algandmed/algandmedToExcel.html';
  const tsv = baltic.decode(await cache.get(source, () => bytes(source), true));
  const [header, ...lines] = tsv.trim().split(/\r?\n/);
  assert.equal(header.split('\t')[1], 'Valdkond');
  assert.equal(header.split('\t')[8], 'Loinc #');
  const labDomains = {};
  const rows = lines.map(line => {
    const fields = line.split('\t');
    const [id, domain, abbreviation, name, fullName, , unit, , identifier] = fields;
    const numeric = /^\d+-\d$/.test(identifier);
    const display = numeric && (fields.at(-8) || fields.at(-7));
    const code = display ? identifier : 'ELHR-' + id;
    labDomains[code] = domain;
    return [code, fullName, display || '', [abbreviation, name !== fullName && name, unit, !numeric && identifier].filter(Boolean).join(' · ')];
  });
  return { labDomains, elhr: { key: 'elhr', group: 'Laboratory', title: 'ELHR · LOINC', source, rows } };
}

async function extract(work, ...options) {
  const extracts = path.join(work, 'extracts.json');
  execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    [fileURLToPath(new URL('import-demo-catalogues.py', import.meta.url)), work, extracts, ...options], { stdio: 'inherit' });
  return JSON.parse(await readFile(extracts, 'utf8'));
}

function checkRows({ key, rows }) {
  assert(rows.length && rows.every(([code, term]) => code && term), key);
  assert.equal(new Set(rows.map(row => row[0])).size, rows.length, key);
}

async function refresh(work) {
  const { labDomains, elhr } = await laboratory();
  const systems = [elhr];
  if (!prepare) systems.unshift(medicines(await cache.get(atcUrl, () => humanAtc(atcUrl), true)));
  for (const [group, ids] of Object.entries(releases)) {
    for (const id of ids) systems.push(await tehik(group, id, work));
  }
  const data = { catalogues: [], labDomains };
  for (const system of systems) {
    checkRows(system);
    const { key } = system;
    if (['rhk10', 'ncsp', 'rfk', 'elhr', 'atc'].includes(key)) data[key] = system;
    else data.catalogues.push(system);
  }
  const urls = ['https://tervisekassa.ee/sites/default/files/toru_2026jul_1.xlsx'];
  if (!prepare) urls.push(packagesUrl);
  for (const url of urls) {
    await writeFile(path.join(work, path.basename(url)), await cache.get(url, () => bytes(url), url.endsWith('.csv')));
  }
  return Object.assign(data, await extract(work, ...(prepare ? ['--without-medicines'] : [])));
}

// Render mounts secret files at runtime. Read only the two revision-1 CSVs
// from the approved archive, never its paths or any publisher URL at startup.
async function completeFromArchive(work, digest) {
  const input = await readRegistryArchive(digest, ['/etc/secrets', path.dirname(directory)]);
  const csv = url => gunzipSync(execFileSync('tar', ['-xOJf', '-', sourceFilename(url, '1')],
    { input, maxBuffer: 16 * 1024 * 1024 }), { maxOutputLength: 64 * 1024 * 1024 });
  const atc = medicines(csv(atcUrl));
  checkRows(atc);
  await writeFile(path.join(work, path.basename(packagesUrl)), csv(packagesUrl));
  const { products } = await extract(work, '--medicines-only');
  const base = JSON.parse(await readFile(baseFile, 'utf8'));
  return { ...base, atc, products };
}

// The build-only file is never accepted as a complete snapshot.
await mkdir(directory, { recursive: true });
const work = await mkdtemp(path.join(directory, 'references-'));
try {
  const data = finish === -1 ? await refresh(work) : await completeFromArchive(work, process.argv[finish + 1]);
  if (prepare) validateBase(data);
  else validate(data);
  if (finish === -1) await cache.save();
  const next = path.join(work, 'snapshot.json');
  await writeFile(next, JSON.stringify(data), { mode: 0o600 });
  if (!process.argv.includes('--check')) await rename(next, prepare ? baseFile : snapshot);
  const systems = [...data.catalogues, data.rhk10, data.ncsp, data.rfk, data.elhr];
  if (!prepare) systems.push(data.atc);
  console.log(prepare ? 'Prepared' : 'Validated', systems.length, 'catalogues with', systems.reduce((sum, s) => sum + s.rows.length, 0), 'entries.');
} finally { await rm(work, { recursive: true, force: true }); }
