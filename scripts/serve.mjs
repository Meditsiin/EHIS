import http from 'node:http';
import https from 'node:https';
import { timingSafeEqual } from 'node:crypto';
import { fullCatalogues } from '../server/ehr-catalogues.mjs';
import { browserAssets, isCatalogueExtract } from './release-files.mjs';
import { readFileSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRequestPool } from '../server/ehr-request-pool.mjs';
import { checkHostedCatalogueAccess, demoPassword, securityHeaders, tlsOptions } from '../server/ehr-security.mjs';

const project = fileURLToPath(new URL('..', import.meta.url));
const host = process.env.HOST || '127.0.0.1';
const loopback = ['127.0.0.1', '::1', 'localhost'].includes(host);
const password = process.env.EHR_CATALOGUE_PASSWORD;
const sample = !fullCatalogues();
if (!sample && !loopback) checkHostedCatalogueAccess(process.env.EHR_ENVIRONMENT, demoPassword, password);
const access = !sample && password && Buffer.from('Basic ' + Buffer.from('demo:' + password).toString('base64'));
const built = process.argv.includes('--dist');
const root = path.resolve(project, built ? 'dist' : '.');
if (built) {
  const { verifyBuild } = await import('./release-files.mjs');
  console.log('Verified EHIS build', await verifyBuild(project));
}
const portFlag = process.argv.indexOf('--port');
const port = Number(portFlag >= 0 ? process.argv[portFlag + 1] : process.env.PORT || 4173);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.md': 'text/plain; charset=utf-8', '.png': 'image/png' };
const clockMode = process.env.EHR_SIMULATION === '1' ? 'fixed' : process.env.EHR_CLOCK_MODE || 'live';
const managed = Boolean(process.env.EHR_WORKER_INDEX && process.send);
// Managed test processes already run in isolated executors and install
// their own fixtures and counters before importing the HTTP entry point.
const ehr = managed
  ? (await import('../server/ehr-api.mjs')).createEhrApi({ clockMode, deferStartup: true, background: process.env.EHR_WORKER_INDEX === '0' })
  : await createRequestPool(clockMode, Number(process.env.EHR_REQUEST_WORKERS || 1));
// Optional HTTPS (TLS 1.2/1.3 only) when EHR_TLS_CERT and EHR_TLS_KEY name PEM files; otherwise plain HTTP on loopback.
const tls = process.env.EHR_TLS_CERT && process.env.EHR_TLS_KEY ? [readFileSync(process.env.EHR_TLS_CERT), readFileSync(process.env.EHR_TLS_KEY)] : null;
function createServer(handler) {
  if (!tls) return http.createServer(handler);
  // Hybrid post-quantum key exchange first where this OpenSSL build offers it.
  try { return https.createServer(tlsOptions(...tls), handler); } catch { return https.createServer(tlsOptions(...tls, 'X25519:P-256'), handler); }
}
// Only these files are served from outside ehr/ and docs/.
const rootFiles = { '/LICENSE': 'LICENSE', '/LICENSE-SERVICES.md': 'LICENSE-SERVICES.md', '/CHANGELOG.md': 'CHANGELOG.md', '/THIRD_PARTY_DATA.md': 'THIRD_PARTY_DATA.md' };
const hsts = tls ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {};
const plain = { ...securityHeaders(), ...hsts, 'Content-Type': 'text/plain; charset=utf-8' };
// Resolve the two roots once. Every requested file still has to resolve
// inside its public root, including after a symlink or junction changes.
const staffRoot = await realpath(path.join(root, 'ehr'));
const docsRoot = await realpath(path.join(root, 'docs'));
// Resolves a request path to a real file inside its public folder, or null. Decoding can turn %2f or %5c into separators
// after URL normalisation, and Windows short names (LOCAL-~1) or links can point elsewhere, so the path on disk is what is checked.
async function publicFile(base, pathname) {
  const asset = browserAssets.get('ehr' + pathname);
  if (!built && asset) return realpath(path.join(base, asset));
  if (rootFiles[pathname]) return realpath(path.join(base, rootFiles[pathname]));
  if (pathname.split(/[\\/]/).some(part => part.startsWith('.'))) return null;
  const docs = pathname === '/docs' || pathname.startsWith('/docs/');
  const folder = docs ? docsRoot : staffRoot;
  const requested = path.resolve(folder, '.' + (docs ? pathname.slice(5) : pathname));
  if (ehr.isDatabaseFile(requested)) return null;
  const filename = await realpath(requested);
  if (filename !== folder && !filename.startsWith(folder + path.sep)) return null;
  if (isCatalogueExtract(path.relative(base, filename).split(path.sep).join('/'))) return null;
  return path.relative(folder, filename).split(path.sep).some(part => part.startsWith('.')) ? null : filename;
}
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/healthz' && ['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(200, plain).end('OK');
      return;
    }
    if (access) {
      const supplied = Buffer.from(req.headers.authorization || '');
      if (supplied.length !== access.length || !timingSafeEqual(supplied, access)) {
        res.writeHead(401, { ...plain, 'WWW-Authenticate': 'Basic realm="EHIS demo", charset="UTF-8"', 'Cache-Control': 'no-store' }).end();
        return;
      }
    }
    if (await ehr.handle(req, res, url)) return;
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, plain).end('Method not allowed'); return; }
    // The portal's relative assets and service worker need /portal/ as their base.
    if (url.pathname === '/portal') {
      res.writeHead(308, { ...plain, Location: '/portal/' + url.search }).end();
      return;
    }
    // Short link to the emergency department board (EMO), for a sign or an NFC tag: ehis.ee/emo.
    if (/^\/emo\/?$/i.test(url.pathname)) {
      res.writeHead(302, { ...plain, Location: '/#ward=ed' }).end();
      return;
    }
    const filename = await publicFile(root, decodeURIComponent(url.pathname));
    if (!filename || ehr.isDatabaseFile(filename)) { res.writeHead(403, plain).end('Forbidden'); return; }
    const file = await stat(filename);
    const target = file.isDirectory() ? path.join(filename, 'index.html') : filename;
    // Keep HTML out of the HTTP cache. Unchanged scripts and styles can be revalidated.
    const info = file.isDirectory() ? await stat(target) : file;
    const etag = `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
    const html = path.extname(target) === '.html';
    const staffPage = target === path.join(staffRoot, 'index.html');
    const headers = { ...securityHeaders(true, staffPage), ...hsts, 'Content-Type': types[path.extname(target)] || 'application/octet-stream', 'Cache-Control': html ? 'no-store' : 'no-cache', ...(html ? {} : { ETag: etag }) };
    if (url.pathname === '/docs' || url.pathname.startsWith('/docs/')) {
      headers['Content-Security-Policy'] = "default-src 'none'; script-src 'none'; style-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
      headers['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()';
    }
    if (!html && req.headers['if-none-match'] === etag) { res.writeHead(304, headers).end(); return; }
    const body = await readFile(target);
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch { res.writeHead(404, plain).end('Not found'); }
});
// Node closes idle keep-alive sockets after 5 s; browser test clients that reuse one later get ECONNRESET.
server.keepAliveTimeout = 65000;
// HOST=0.0.0.0 for hosted deploys (e.g. Render); loopback by default.
// A hosted deploy terminates TLS at its proxy; anything else on a network address sends sessions in clear.
if (!tls && !loopback) process.stderr.write(`Warning: plain HTTP on ${host}. Put a TLS proxy in front, or set EHR_TLS_CERT and EHR_TLS_KEY.\n`);
function listen() {
  server.listen(port, host, () => {
    process.stdout.write(`EHIS local preview: ${tls ? 'https' : 'http'}://${host}:${server.address().port}\n`);
    if (process.send) process.send({ port: server.address().port });
  });
}
if (managed) {
  process.once('message', () => { ehr.start(); listen(); });
  process.send('ready');
} else listen();
server.on('error', error => { ehr.close(); process.stderr.write(error.message + '\n'); process.exitCode = 1; });
server.on('close', () => ehr.close());
if (!managed && process.send) process.on('message', message => {
  if (message === 'stop') { process.disconnect(); server.close(); }
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());
